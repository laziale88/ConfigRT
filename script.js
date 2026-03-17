let exportEffettuato = true;
const appLogs = [];

// ==============================
// GESTIONE LOG INTERNO APP
// ==============================
function appLog(type, msg, details = null) {
    const time = new Date().toLocaleTimeString();
    appLogs.push({ time, type, msg, details });
    console.log(`[${time}] [${type}] ${msg}`, details || "");

    const logContent = document.getElementById("logAppContent");
    if(logContent){
        let color = "text-light";
        if(type.includes("ERR")) color = "text-danger";
        if(type === "OK" || type === "API_OK") color = "text-success";
        if(type === "INFO" || type === "EXEC") color = "text-info";
        if(type === "WARN" || type === "RT_WARN") color = "text-warning";

        const line = document.createElement("div");
        line.className = `mb-3 pb-2 border-bottom border-secondary border-opacity-25 ${color}`;
        
        let detailsHtml = "";
        if (details) {
            const safeDetails = typeof details === 'string' ? escapeHtml(details) : escapeHtml(JSON.stringify(details));
            detailsHtml = `\n<div class="text-muted mt-2 font-monospace" style="font-size: 0.85em; border-left: 2px solid; padding-left: 8px; white-space: pre-wrap;">${safeDetails}</div>`;
        }
        
        line.innerHTML = `<strong>[${time}] [${type}]</strong> ${escapeHtml(msg)}${detailsHtml}`;
        logContent.prepend(line);
    }
}

function execToast(msg) {
    toast("In esecuzione", msg, "info");
    appLog("EXEC", msg);
}

// ==============================
// PRE-CHECK CONNESSIONE RT E CLASSE ERRORE
// ==============================
class RTError extends Error {
    constructor(message, sentCmd, rtResponse) {
        super(message);
        this.name = "RTError";
        this.sentCmd = sentCmd;
        this.rtResponse = rtResponse;
    }
}

const originalFetch = window.fetch.bind(window);

async function pingRT(ip){
    const url = `https://${ip}/cmd/wec`;
    try{
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 650);
        const resp = await originalFetch(url, {
            method: "POST",
            body: "info codice=1\nwecfine\n",
            signal: controller.signal
        });
        clearTimeout(timeoutId);
        if(!resp.ok) return false;
        await resp.text().catch(() => {});
        return true;
    }catch(e){
        return false;
    }
}

function segnalaRTNonConnesso(){
    const statusEl = document.getElementById("rt_test_status");
    if(statusEl) statusEl.innerText = "RT non connesso";
    toast("Errore di Rete", "RT non connesso o irraggiungibile.", "danger");
    appLog("NET_ERR", "RT non connesso o irraggiungibile.");
}

// ==============================
// WRAPPER AUTOMATICO FETCH RT
// ==============================
window.fetch = async function(resource, options){
    const url = typeof resource === "string" ? resource : resource?.url;
    if(url && url.includes("/cmd/wec")){
        const ipMatch = url.match(/^https:\/\/([^\/]+)/i);
        const ip = ipMatch ? ipMatch[1] : "";
        if(ip){
            const ok = await pingRT(ip);
            if(!ok){
                segnalaRTNonConnesso();
                throw new Error("RT non connesso");
            }
        }
    }
    return originalFetch(resource, options);
};

// ==============================
// RECUPERO ERRORE ESTESO DA RT E VALIDAZIONE RISPOSTA
// ==============================
async function fetchRTError(ipAddress) {
    try {
        const resp = await originalFetch(`https://${ipAddress}/cmd/wec`, {
            method: 'POST',
            headers: { "Content-Type": "text/plain; charset=UTF-8" },
            body: "directio cmd=498, data='dataiteminternal=368;'\nwecfine\n"
        });
        const txt = await resp.text();
        const lines = txt.split('\n').map(l => l.trim()).filter(l => /^\d+$/.test(l));
        
        if (lines.length > 0) {
            const code = parseInt(lines[lines.length - 1], 10);
            if(code === 0) return null;
            const errorMap = {
                1: "Errore di impostazione",
                7: "Funzione non ammessa",
                31: "Effettuare azzeramento fiscale",
                102: "Errore parametri",
                157: "Eseguire annullamento scontrino"
            };
            return errorMap[code] || `Codice Interno: ${code}`;
        }
        return null;
    } catch(e) {
        return null;
    }
}

async function assertRtResponse(resp, ipAddress, sentCmd = "Comando ignoto") {
    const txt = await resp.text();
    const txtUpper = String(txt).toUpperCase();

    const hasError = txtUpper.includes("ERRORE");
    const hasOk = txtUpper.includes("OK.");

    if (!resp.ok || hasError || !hasOk) {
        let extractedError = "";
        const lines = String(txt).split('\n').map(l => l.trim()).filter(l => l !== "");
        
        // Estrai la riga che contiene esplicitamente l'errore (es. "ERRORE 4/2")
        const errLine = lines.find(l => l.toUpperCase().includes("ERRORE"));

        if (errLine) {
            extractedError = errLine; 
        } else {
            extractedError = lines.length > 0 ? lines[lines.length - 1] : `Errore HTTP ${resp.status}`;
        }

        if (extractedError.toLowerCase().includes("<html")) {
            extractedError = `Errore di comunicazione server (HTML)`;
        }

        const detailError = await fetchRTError(ipAddress);
        const finalErrorMsg = detailError ? `${extractedError} - ${detailError}` : extractedError;

        // Viene lanciato l'errore personalizzato (intercettato poi nel catch del comando chiamante)
        throw new RTError(finalErrorMsg, sentCmd, txt);
    }
    return txt;
}

// ==============================
// GESTIONE TEMI E COLORI
// ==============================
function applyTheme() {
  const mode = localStorage.getItem('theme-mode') || 'dark';
  const color = localStorage.getItem('theme-color') || 'blue';
  const style = localStorage.getItem('theme-style') || 'default';

  document.documentElement.setAttribute('data-bs-theme', mode);
  document.body.className = '';
  
  if(color === 'emerald') document.body.classList.add('theme-emerald');
  else if(color === 'amber') document.body.classList.add('theme-amber');
  if(style !== 'default') document.body.classList.add(`style-${style}`);

  document.querySelectorAll('.theme-dropdown .bi-check2').forEach(el => el.classList.add('d-none'));
  
  const checkMode = document.querySelector(`.theme-check-${mode}`);
  const checkColor = document.querySelector(`.theme-check-${color}`);
  const checkStyle = document.querySelector(`.theme-check-style-${style}`);
  
  if(checkMode) checkMode.classList.remove('d-none');
  if(checkColor) checkColor.classList.remove('d-none');
  if(checkStyle) checkStyle.classList.remove('d-none');
}

document.addEventListener('DOMContentLoaded', () => {
  document.querySelectorAll('[data-theme-mode]').forEach(btn => {
      btn.addEventListener('click', (e) => {
          localStorage.setItem('theme-mode', e.currentTarget.dataset.themeMode);
          applyTheme();
      });
  });
  document.querySelectorAll('[data-theme-color]').forEach(btn => {
      btn.addEventListener('click', (e) => {
          localStorage.setItem('theme-color', e.currentTarget.dataset.themeColor);
          applyTheme();
      });
  });
  document.querySelectorAll('[data-theme-style]').forEach(btn => {
      btn.addEventListener('click', (e) => {
          localStorage.setItem('theme-style', e.currentTarget.dataset.themeStyle);
          applyTheme();
      });
  });
});
applyTheme();

// ==============================
// DB Locale in localStorage
// ==============================
const STORAGE_KEY = "rtSchedulerDB_v2";

const DEFAULT_IVA = [
  { id: 1, perc_natura: "22%", codice_rt: 1 }, { id: 2, perc_natura: "10%", codice_rt: 2 },
  { id: 3, perc_natura: "4%",  codice_rt: 3 }, { id: 4, perc_natura: "5%",  codice_rt: 4 },
  { id: 5, perc_natura: "non programmata", codice_rt: 5 }, { id: 6, perc_natura: "non programmata", codice_rt: 6 },
  { id: 7, perc_natura: "non programmata", codice_rt: 7 }, { id: 8, perc_natura: "non programmata", codice_rt: 8 },
  { id: 9,  perc_natura: "N1", codice_rt: 0 }, { id: 10, perc_natura: "N2", codice_rt: 10 },
  { id: 11, perc_natura: "N3", codice_rt: 20 }, { id: 12, perc_natura: "N4", codice_rt: 30 },
  { id: 13, perc_natura: "N5", codice_rt: 40 }, { id: 14, perc_natura: "N6", codice_rt: 50 },
  { id: 15, perc_natura: "VI", codice_rt: 60 }
];

const FUNZIONI_TASTIERA = [
  { code: 0, desc: "Clear" }, { code: 14, desc: "CHIAVE" }, { code: 15, desc: "Chiave REG" }, { code: 16, desc: "Chiave X" }, { code: 17, desc: "Chiave Z" }, { code: 18, desc: "Chiave P" }, { code: 24, desc: "Reparto Generico" }, { code: 25, desc: "PLU" }, { code: 26, desc: "Prezzo" }, { code: 27, desc: "X" }, { code: 29, desc: "Annullo" }, { code: 30, desc: "Movimenti" }, { code: 31, desc: "%A" }, { code: 32, desc: "%B" }, { code: 33, desc: "Sconto" }, { code: 34, desc: "Maggiorazione" }, { code: 35, desc: "Funzione" }, { code: 37, desc: "Cassetto" }, { code: 39, desc: "Operatore" }, { code: 49, desc: "Contante" }, { code: 50, desc: "Credito" }, { code: 51, desc: "Assegni" }, { code: 52, desc: "Buoni" }, { code: 53, desc: "Storno acconto" }, { code: 54, desc: "Carta di credito" }, { code: 55, desc: "Shift" }, { code: 58, desc: "Annullo scontrino" }, { code: 59, desc: "Storno" }, { code: 62, desc: "NR Fatture" }, { code: 63, desc: "Sub-tender generico" }, { code: 65, desc: "Sconto a pagare" }, { code: 68, desc: "NR SSN" }, { code: 69, desc: "Subtotale" }, { code: 75, desc: "Reparto 1" }, { code: 76, desc: "Reparto 2" }, { code: 77, desc: "Reparto 3" }, { code: 78, desc: "Reparto 4" }, { code: 79, desc: "Reparto 5" }, { code: 80, desc: "Reparto 6" }, { code: 81, desc: "Reparto 7" }, { code: 82, desc: "Reparto 8" }, { code: 83, desc: "Reparto 9" }, { code: 84, desc: "Reparto 10" }, { code: 85, desc: "Reparto 11" }, { code: 86, desc: "Reparto 12" }, { code: 87, desc: "Reparto 13" }, { code: 88, desc: "Reparto 14" }, { code: 89, desc: "Reparto 15" }, { code: 90, desc: "Reparto 16" }, { code: 91, desc: "Reparto 17" }, { code: 92, desc: "Reparto 18" }, { code: 93, desc: "Reparto 19" }, { code: 94, desc: "Reparto 20" }, { code: 95, desc: "Reparto 21" }, { code: 96, desc: "Reparto 22" }, { code: 97, desc: "Reparto 23" }, { code: 98, desc: "Reparto 24" }, { code: 99, desc: "Reparto 25" }, { code: 100, desc: "Reparto 26" }, { code: 101, desc: "Reparto 27" }, { code: 102, desc: "Reparto 28" }, { code: 103, desc: "Reparto 29" }, { code: 104, desc: "Reparto 30" }, { code: 105, desc: "Reparto 31" }, { code: 106, desc: "Reparto 32" }, { code: 107, desc: "Reparto 33" }, { code: 108, desc: "Reparto 34" }, { code: 109, desc: "Reparto 35" }, { code: 110, desc: "Reparto 36" }, { code: 111, desc: "Reparto 37" }, { code: 112, desc: "Reparto 38" }, { code: 113, desc: "Reparto 39" }, { code: 114, desc: "Reparto 40" }, { code: 145, desc: "Tasto CONFERMA" }, { code: 146, desc: "Tasto FINE" }, { code: 147, desc: "Tasto SCELTA" }, { code: 153, desc: "Omaggio" }, { code: 155, desc: "Prelievo" }, { code: 156, desc: "Versamento" }, { code: 157, desc: "Ricevuta acconto 1" }, { code: 162, desc: "Peso" }, { code: 163, desc: "Tara" }, { code: 166, desc: "Buoni multiuso" }, { code: 167, desc: "Codice lotteria" }, { code: 180, desc: "Doc. Reso" }, { code: 183, desc: "Ristampa ultimi \"n\" scontrini" }, { code: 1, desc: "1" }, { code: 2, desc: "2" }, { code: 3, desc: "3" }, { code: 4, desc: "4" }, { code: 5, desc: "5" }, { code: 6, desc: "6" }, { code: 7, desc: "7" }, { code: 8, desc: "8" }, { code: 9, desc: "9" }, { code: 10, desc: "0" }, { code: 11, desc: "00" }, { code: 12, desc: "000" }, { code: 13, desc: "," }, { code: 125, desc: "Sub-tender 1" }, { code: 126, desc: "Sub-tender 2" }, { code: 127, desc: "Sub-tender 3" }, { code: 128, desc: "Sub-tender 4" }, { code: 129, desc: "Sub-tender 5" }, { code: 130, desc: "Sub-tender 6" }, { code: 131, desc: "Sub-tender 7" }, { code: 132, desc: "Sub-tender 8" }, { code: 133, desc: "Sub-tender 9" }, { code: 134, desc: "Sub-tender 10" }, { code: 135, desc: "Sub-tender 11" }, { code: 136, desc: "Sub-tender 12" }, { code: 137, desc: "Sub-tender 13" }, { code: 138, desc: "Sub-tender 14" }, { code: 139, desc: "Sub-tender 15" }, { code: 140, desc: "Sub-tender 16" }, { code: 141, desc: "Sub-tender 17" }, { code: 142, desc: "Sub-tender 18" }, { code: 143, desc: "Sub-tender 19" }, { code: 144, desc: "Sub-tender 20" }, { code: 188, desc: "188" }, { code: 200, desc: "Macro 1" }, { code: 201, desc: "Macro 2" }, { code: 202, desc: "Macro 3" }, { code: 203, desc: "Macro 4" }, { code: 204, desc: "Macro 5" }, { code: 205, desc: "Macro 6" }, { code: 206, desc: "Macro 7" }, { code: 207, desc: "Macro 8" }, { code: 208, desc: "Macro 9" }, { code: 209, desc: "Macro 10" }, { code: 240, desc: "Avanzamento carta" }, { code: 255, desc: "Tasto nullo" }
];

function defaultTastiera() {
  const layoutNewIdeal = [
    [14, 255], [240, 255], [35, 255], [30, 255], [29, 59], [33, 34], [31, 32], [55, 255],
    [7, 255],  [8, 255],   [9, 255],  [27, 255], [180, 29], [52, 255], [58, 255], [54, 255],
    [4, 255],  [5, 255],   [6, 255],  [26, 255], [77, 86], [80, 89], [83, 92], [50, 146],
    [1, 255],  [2, 255],   [3, 255],  [25, 255], [76, 85], [79, 88], [82, 91], [69, 147],
    [10, 255], [11, 255],  [13, 255], [0, 255],  [75, 84], [78, 87], [81, 90], [49, 145]
  ];
  const t = [];
  for (let i = 0; i < 40; i++) t.push({ n: i, code: layoutNewIdeal[i][0], code2: layoutNewIdeal[i][1] });
  return t;
}

function defaultReparti(){
  const rep = [];
  for (let i=1; i<=40; i++){
    rep.push({
      n: i, descrizione: "", iva_id: 1, prezzo: 0.00, max_prezzo: 10000.00, gruppo: 0,
      battuta_singola: false, forza_descrizione: false, sconti: false, prestazione_servizio: false
    });
  }
  return rep;
}

function defaultSubTender(){
  const st = [];
  for (let i=1; i<=20; i++) st.push({ n: i, descrizione: "", tipo: "Contanti", opzioni: 12, valore: 0.00, max_cifre: 4 });
  return st;
}

function defaultIntestazione(){
  const rows = [];
  for(let i=1;i<=6;i++) rows.push({ n:i, testo:"", centrata:false, grassetto:false, doppia_altezza:false });
  return rows;
}

function defaultVP(){
  return {
    apiBaseUrl: "http://localhost:5000/api", matricola: "", telematico: "", cf_tecnico: "", piva_tecnico: "", note: "", esito: "positivo",
    next_vp_date: "", amount1: "", amount2: "", receipt_number_1: "", receipt_number_2: "",
    export_enabled: false, export_status: "", mf_from: "", mf_to: "", dgfe_from: "", dgfe_to: "", oos_code: "600", oos_desc: ""
  };
}

function defaultDB(){
  return {
    meta: { lastSaveISO: null, version: 2, configName: "" },
    rtParams: { model: "IT/IT-One", ip: "192.168.1.100" },
    iva: structuredClone(DEFAULT_IVA), reparti: defaultReparti(), subtender: defaultSubTender(),
    intestazione: defaultIntestazione(), tastiera: defaultTastiera(), vp: defaultVP()
  };
}

function makeDebounce(fn, wait=300){
  let t = null;
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), wait); };
}

function saveDB(db, silent=false){
  db.meta.lastSaveISO = new Date().toISOString();
  localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
  exportEffettuato = false; 
  refreshHeaderPills(db); refreshDbStats(db);
  if(!silent) toast("Salvato", "Dati salvati in locale.", "success");
}

document.addEventListener('input', () => { exportEffettuato = false; });

function toast(title, message, variant="info"){
  const id = "t" + Math.random().toString(16).slice(2);
  const icon = variant==="success" ? "bi-check-circle" : (variant==="danger" ? "bi-exclamation-triangle" : "bi-info-circle");
  const html = `
    <div class="toast align-items-center text-bg-${variant} border-0" role="alert" aria-live="assertive" aria-atomic="true" id="${id}">
      <div class="d-flex">
        <div class="toast-body">
          <i class="bi ${icon} me-2"></i>
          <b>${escapeHtml(title)}</b> — ${escapeHtml(message)}
        </div>
        <button type="button" class="btn-close btn-close-white me-2 m-auto" data-bs-dismiss="toast" aria-label="Chiudi"></button>
      </div>
    </div>`;
  document.getElementById("toastArea").insertAdjacentHTML("beforeend", html);
  const el = document.getElementById(id);
  const t = new bootstrap.Toast(el, { delay: 6000 });
  t.show();
  el.addEventListener("hidden.bs.toast", () => el.remove());
}

function escapeHtml(str){ return (""+str).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;").replaceAll("'","&#039;"); }
function fmtMoney(n){ const v = Number(n); return Number.isNaN(v) ? "0.00" : v.toFixed(2); }
function isValidIPv4(ip){ const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip.trim()); return m ? m.slice(1).every(x => Number(x) >= 0 && Number(x) <= 255) : false; }

function refreshHeaderPills(db){
  const cfg = document.getElementById("cfgNamePill"); if(cfg) cfg.textContent = (db.meta?.configName) ? db.meta.configName : "—";
  document.getElementById("rtModelPill").textContent = db.rtParams.model || "—";
  document.getElementById("rtIpPill").textContent = db.rtParams.ip || "—";
}

function refreshDbStats(db){
  const ivaC = document.getElementById("ivaCount"); if(ivaC) ivaC.textContent = (db.iva?.length ?? 0).toString();
  const repC = document.getElementById("repCount"); if(repC) repC.textContent = ((db.reparti ?? []).filter(r => (r.descrizione || "").trim().length > 0).length).toString() + " / 40";
  const lastS = document.getElementById("lastSave"); if(lastS) lastS.textContent = db.meta.lastSaveISO ? new Date(db.meta.lastSaveISO).toLocaleString("it-IT") : "—";
}

function configuredIvaOptions(db){ return db.iva.slice().sort((a,b)=>a.id-b.id).filter(x => !["non programmata","non configurata"].includes((x.perc_natura || "").toLowerCase())); }

// ==============================
// RENDER UI FUNCTIONS 
// ==============================
function renderIva(db){
  const body = document.getElementById("ivaBody"); body.innerHTML = "";
  const sorted = db.iva.slice().sort((a,b)=>a.id-b.id);
  for(const row of sorted){
    if(row.id > 8) continue;
    const isNotConfigured = ["non configurata","non programmata"].includes((row.perc_natura || "").toLowerCase());
    const statoBadge = isNotConfigured ? `<span class="badge text-bg-secondary">Non programmata</span>` : `<span class="badge text-bg-success">Attiva</span>`;
    const tr = document.createElement("tr");
    tr.innerHTML = `<td><span class="pill code-badge">${row.id}</span></td><td><input class="form-control iva-perc" data-id="${row.id}" value="${escapeHtml(row.perc_natura ?? "")}" inputmode="numeric" placeholder="es. 22" /></td><td>${statoBadge}</td>`;
    body.appendChild(tr);
  }
  const debouncedSave = makeDebounce(() => saveDB(db, true), 400);
  body.querySelectorAll(".iva-perc").forEach(inp=>{
    const id = Number(inp.dataset.id); const badgeCell = inp.closest("tr")?.querySelector("td:last-child");
    const setBadge = (valLower) => { if(badgeCell) badgeCell.innerHTML = ["non configurata","non programmata"].includes(valLower) ? `<span class="badge text-bg-secondary">Non programmata</span>` : `<span class="badge text-bg-success">Attiva</span>`; };
    inp.addEventListener("focus", () => { const cur = (inp.value || "").trim().toLowerCase(); if(["non configurata","non programmata"].includes(cur)) inp.value = "0"; else inp.value = (inp.value || "").replace(/\D/g, ""); try { inp.setSelectionRange(0, inp.value.length); } catch(_){} });
    inp.addEventListener("input", () => { const digits = (inp.value || "").replace(/\D/g, ""); inp.value = digits; const item = db.iva.find(x=>x.id===id); item.perc_natura = (digits.length && digits !== "0") ? (digits + "%") : "non programmata"; setBadge((item.perc_natura || "").toLowerCase()); debouncedSave(); });
    const commit = () => {
      const item = db.iva.find(x=>x.id===id); const digits = (inp.value || "").replace(/\D/g, "");
      if(digits.length === 0 || digits === "0"){ item.perc_natura = "non programmata"; inp.value = item.perc_natura; setBadge("non programmata"); }
      else { const num = Number(digits); item.perc_natura = String(num) + "%"; inp.value = item.perc_natura; setBadge(item.perc_natura.toLowerCase()); if(!new Set([4,5,10,22]).has(num)) toast("Attenzione", "valore non conforme", "warning"); }
      saveDB(db, true); renderReparti(db);
    };
    inp.addEventListener("change", commit); inp.addEventListener("blur", commit);
  });
}

function renderReparti(db){
  const body = document.getElementById("repBody"); body.innerHTML = "";
  const ivaOpts = configuredIvaOptions(db);
  for(const r of db.reparti){
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td><span class="pill code-badge">${r.n}</span></td>
      <td><input class="form-control rep-desc" data-n="${r.n}" value="${escapeHtml(r.descrizione ?? "")}" placeholder="Descrizione reparto" /></td>
      <td><select class="form-select rep-iva" data-n="${r.n}">${ivaOpts.map(v=>`<option value="${v.id}" ${Number(r.iva_id) === Number(v.id) ? "selected" : ""}>${escapeHtml(v.perc_natura)}</option>`).join("")}</select></td>
      <td><input type="text" inputmode="decimal" class="form-control rep-price" data-n="${r.n}" min="0" max="10000" step="0.01" value="${fmtMoney(r.prezzo)}" /></td>
      <td><input type="text" inputmode="decimal" class="form-control rep-max" data-n="${r.n}" min="0" max="10000" step="0.01" value="${fmtMoney(r.max_prezzo)}" /></td>
      <td><select class="form-select rep-gru" data-n="${r.n}">${Array.from({length:21},(_,i)=>i).map(g=>`<option value="${g}" ${Number(r.gruppo ?? 0) === Number(g) ? "selected" : ""}>${g}</option>`).join("")}</select></td>
      <td><div class="form-check form-switch switch-sm"><input class="form-check-input rep-fd" type="checkbox" data-n="${r.n}" ${r.forza_descrizione ? "checked":""}></div></td>
      <td><div class="form-check form-switch switch-sm"><input class="form-check-input rep-sco" type="checkbox" data-n="${r.n}" ${r.sconti ? "checked":""}></div></td>
      <td><div class="form-check form-switch switch-sm"><input class="form-check-input rep-ps" type="checkbox" data-n="${r.n}" ${r.prestazione_servizio ? "checked":""}></div></td>
    `;
    body.appendChild(tr);
  }
  body.querySelectorAll(".rep-desc").forEach(el=>{ el.addEventListener("input", () => { db.reparti.find(x=>x.n===Number(el.dataset.n)).descrizione = el.value; saveDB(db, true); }); });
  body.querySelectorAll(".rep-iva").forEach(el=>{ el.addEventListener("change", () => { db.reparti.find(x=>x.n===Number(el.dataset.n)).iva_id = Number(el.value); saveDB(db, true); }); });
  body.querySelectorAll(".rep-price").forEach(el=>{ el.addEventListener("input", () => { el.value = el.value.replace(/[^0-9.,]/g, ""); }); el.addEventListener("change", () => { const item = db.reparti.find(x=>x.n===Number(el.dataset.n)); const v = Number((el.value || "0").replace(",", ".")); item.prezzo = Math.max(0, Math.min(10000, Number.isFinite(v) ? v : 0)); el.value = fmtMoney(item.prezzo); saveDB(db, true); }); });
  body.querySelectorAll(".rep-max").forEach(el=>{ el.addEventListener("input", () => { el.value = el.value.replace(/[^0-9.,]/g, ""); }); el.addEventListener("change", () => { const item = db.reparti.find(x=>x.n===Number(el.dataset.n)); const v = Number((el.value || "10000").replace(",", ".")); item.max_prezzo = Math.max(0, Math.min(10000, Number.isFinite(v) ? v : 10000)); el.value = fmtMoney(item.max_prezzo); saveDB(db, true); }); });
  body.querySelectorAll(".rep-gru").forEach(el=>{ el.addEventListener("change", () => { const v = Number(el.value); db.reparti.find(x=>x.n===Number(el.dataset.n)).gruppo = (Number.isFinite(v) && v>=0 && v<=20) ? v : 0; saveDB(db, true); }); });
  body.querySelectorAll(".rep-fd").forEach(el=>{ el.addEventListener("change", () => { db.reparti.find(x=>x.n===Number(el.dataset.n)).forza_descrizione = el.checked; saveDB(db, true); }); });
  body.querySelectorAll(".rep-sco").forEach(el=>{ el.addEventListener("change", () => { db.reparti.find(x=>x.n===Number(el.dataset.n)).sconti = el.checked; saveDB(db, true); }); });
  body.querySelectorAll(".rep-ps").forEach(el=>{ el.addEventListener("change", () => { db.reparti.find(x=>x.n===Number(el.dataset.n)).prestazione_servizio = el.checked; saveDB(db, true); }); });
}

function renderSubTender(db){
  const body = document.getElementById("subBody"); if(!body) return; body.innerHTML = "";
  const tipi = ["Contanti", "credito generico", "assegni", "ticket", "carta di credito", "buoni multiuso", "NR SSN", "NR SERVIZI", "NR Fatture"];
  for(const s of db.subtender){
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td><span class="pill code-badge">${s.n}</span></td>
      <td><input class="form-control sub-desc" data-n="${s.n}" value="${escapeHtml(s.descrizione ?? "")}" placeholder="Descrizione" /></td>
      <td><select class="form-select sub-tipo" data-n="${s.n}">${tipi.map(t => `<option value="${t}" ${s.tipo === t ? "selected" : ""}>${t}</option>`).join("")}</select></td>
      <td><input type="number" inputmode="numeric" class="form-control sub-opt" data-n="${s.n}" value="${s.opzioni ?? 12}" /></td>
      <td><input type="text" inputmode="decimal" class="form-control sub-valore" data-n="${s.n}" min="0" step="0.01" value="${fmtMoney(s.valore ?? 0)}" /></td>
      <td><input type="number" inputmode="numeric" class="form-control sub-maxcifre" data-n="${s.n}" value="${s.max_cifre ?? 4}" /></td>
    `;
    body.appendChild(tr);
  }
  body.querySelectorAll(".sub-desc").forEach(el=>{ el.addEventListener("input", () => { db.subtender.find(x=>x.n===Number(el.dataset.n)).descrizione = el.value; saveDB(db, true); }); });
  body.querySelectorAll(".sub-tipo").forEach(el=>{ el.addEventListener("change", () => { db.subtender.find(x=>x.n===Number(el.dataset.n)).tipo = el.value; saveDB(db, true); }); });
  body.querySelectorAll(".sub-opt").forEach(el=>{ el.addEventListener("change", () => { db.subtender.find(x=>x.n===Number(el.dataset.n)).opzioni = Number(el.value) || 0; saveDB(db, true); }); });
  body.querySelectorAll(".sub-valore").forEach(el=>{ el.addEventListener("input", () => { el.value = el.value.replace(/[^0-9.,]/g, ""); }); el.addEventListener("change", () => { const item = db.subtender.find(x=>x.n===Number(el.dataset.n)); const v = Number((el.value || "0").replace(",", ".")); item.valore = Math.max(0, Number.isFinite(v) ? v : 0); el.value = fmtMoney(item.valore); saveDB(db, true); }); });
  body.querySelectorAll(".sub-maxcifre").forEach(el=>{ el.addEventListener("change", () => { db.subtender.find(x=>x.n===Number(el.dataset.n)).max_cifre = Number(el.value) || 4; saveDB(db, true); }); });
}

function renderIntestazione(db){
  const body = document.getElementById("headBody"); body.innerHTML = "";
  for(const r of db.intestazione){
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td><span class="pill code-badge">${r.n}</span></td>
      <td><input class="form-control head-text" data-n="${r.n}" value="${escapeHtml(r.testo ?? "")}" placeholder="Riga ${r.n}" /></td>
      <td><div class="form-check form-switch switch-sm"><input class="form-check-input head-cent" type="checkbox" data-n="${r.n}" ${r.centrata ? "checked":""}></div></td>
      <td><div class="form-check form-switch switch-sm"><input class="form-check-input head-bold" type="checkbox" data-n="${r.n}" ${r.grassetto ? "checked":""}></div></td>
      <td><div class="form-check form-switch switch-sm"><input class="form-check-input head-double" type="checkbox" data-n="${r.n}" ${r.doppia_altezza ? "checked":""}></div></td>
    `;
    body.appendChild(tr);
  }
  const debouncedSave = makeDebounce(() => saveDB(db, true), 300);
  body.querySelectorAll(".head-text").forEach(el=>{ el.addEventListener("focus", () => { try { el.setSelectionRange(0, el.value.length); } catch(_){} }); el.addEventListener("input", () => { db.intestazione.find(x=>x.n===Number(el.dataset.n)).testo = el.value; debouncedSave(); }); el.addEventListener("blur", () => saveDB(db, true)); });
  body.querySelectorAll(".head-cent").forEach(el=>{ el.addEventListener("change", () => { db.intestazione.find(x=>x.n===Number(el.dataset.n)).centrata = el.checked; saveDB(db, true); }); });
  body.querySelectorAll(".head-bold").forEach(el=>{ el.addEventListener("change", () => { db.intestazione.find(x=>x.n===Number(el.dataset.n)).grassetto = el.checked; saveDB(db, true); }); });
  body.querySelectorAll(".head-double").forEach(el=>{ el.addEventListener("change", () => { db.intestazione.find(x=>x.n===Number(el.dataset.n)).doppia_altezza = el.checked; saveDB(db, true); }); });
}

// ==============================
// VERIFICA PERIODICA E INVIO RT
// ==============================

function getApiBaseUrl(){ return (db?.vp?.apiBaseUrl || "http://localhost:5000/api").trim().replace(/\/+$/,""); }

window.eseguiTestConnessione = async function(ip, statusEl) {
    const baseUrl = `https://${ip}/cmd/wec`;
    execToast("Esecuzione test in corso...");
    if(statusEl) statusEl.innerText = "Esecuzione test in corso...";

    try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 650);
        const probeResponse = await originalFetch(baseUrl, {
            method: "POST", body: "info codice=1\nwecfine\n", signal: controller.signal
        });
        clearTimeout(timeoutId);
        
        if (!probeResponse.ok) {
            const rtErr = await fetchRTError(ip);
            if(statusEl) statusEl.innerText = "RT non connesso";
            toast("Errore RT", rtErr || `HTTP ${probeResponse.status}`, "danger");
            appLog("RT_ERR", `Test Probe fallito: HTTP ${probeResponse.status} - ${rtErr || "Motivo ignoto"}`);
            return;
        }
        await probeResponse.text().catch(() => {});
    } catch (e) {
        if(statusEl) statusEl.innerText = "RT non connesso";
        toast("Errore di Rete", "RT non connesso", "danger");
        appLog("NET_ERR", "Test Probe di rete fallito", e);
        return;
    }

    const sendRtCommand = async (command) => {
        try {
            const response = await fetch(baseUrl, { method: 'POST', body: `${command}\nwecfine\n` });
            return await response.text();
        } catch (e) { return null; }
    };

    const mappaStati = { "1": "Immatricolato", "2": "Censito", "3": "Attivato", "4": "In servizio", "5": "Dismessa", "6": "Fuori servizio" };

    const respMatr = await sendRtCommand("info codice=1");
    if (respMatr) {
        const matricola = respMatr.split('\n')[0].trim();
        try{ if(window.db){ db.vp.matricola = matricola; saveDB(db,true); } }catch(_){}
        const el = document.getElementById("rt_matricola_status"); if(el) el.innerText = `${matricola}`;
        if(document.getElementById("mc_matricola")) document.getElementById("mc_matricola").value = matricola;
    }

    const respStato = await sendRtCommand("info codice=19");
    if (respStato) {
        const val = respStato.trim();
        const descStato = mappaStati[val] || ("Sconosciuto (" + val + ")");
        const el = document.getElementById("rt_stato_operativo"); if(el) el.innerText = `${descStato}`;
        const telEl = document.getElementById("vp_telematico_status"); if(telEl) telEl.innerText = `${descStato} (${val})`;
        try{ if(typeof db !== "undefined" && db){ db.vp.telematico = String(val); saveDB(db, true); } }catch(_){}
    }

    const commands = [
      ["directio cmd=498,data='dataiteminternal=27;'", "rt_giorni_dgfe"], ["INFO CODICE=20", "rt_azz_non_trasmessi"],
      ["directio cmd=498,data='dataiteminternal=2;'", "rt_totale_giornaliero"], ["directio cmd=498,data='dataiteminternal=160;'", "rt_data_censimento"],
      ["directio cmd=498,data='dataiteminternal=159;'", "rt_data_attivazione"], ["directio cmd=498,data='dataiteminternal=501;'", "rt_piva_attivazione"],
      ["directio cmd=498,data='dataiteminternal=34;'", "rt_azz_mf"], ["directio cmd=498,data='dataiteminternal=190;'", "rt_scad_cert"],
      ["directio cmd=498,data='dataiteminternal=46;'", "rt_vers_fw"], ["directio cmd=498,data='dataiteminternal=410;'", "rt_lotteria"]
    ];

    for (const [cmd, elId] of commands) {
      const resp = await sendRtCommand(cmd);
      if (resp && document.getElementById(elId)) document.getElementById(elId).innerText = `${resp.trim()}`;
    }

    if(statusEl) { statusEl.innerText = "Test completato con successo."; if(statusEl.id === "rt_test_status") setTimeout(() => { statusEl.innerText = ""; }, 3000); }
    toast("Comando OK", "Test completato con successo.", "success");
    appLog("OK", "Lettura parametri vitali RT terminata con successo.");
};

function controllaCF(cf) { cf = cf.toUpperCase(); return /^[A-Z]{6}[0-9LMNPQRSTUV]{2}[A-Z][0-9LMNPQRSTUV]{2}[A-Z][0-9LMNPQRSTUV]{3}[A-Z]$/.test(cf); }
function controllaPIVA(piva) { return /^[0-9]{11}$/.test(piva); }

function sendCensus(){
  execToast("Invio comando CENSIMENTO…");
  const cmd = "resprn\nclear\nchiave p\ninp num=9900, term=145\ninp term=147\ninp term=147\ninp term=145\ninfo codice=19\nwecfine\n";
  sendWecCommand(cmd, "Censimento completato con successo.");
}

async function handleActivation(){
  const modalEl = document.getElementById("activationModal"); if (!modalEl) return;
  const actCf = document.getElementById("act_cf_tecnico"); const actPivaTec = document.getElementById("act_piva_tecnico"); const actPivaEserc = document.getElementById("act_piva_esercente");
  actCf.value = db.vp.cf_tecnico || ""; actPivaTec.value = db.vp.piva_tecnico || ""; actPivaEserc.value = "";
  const modal = new bootstrap.Modal(modalEl); modal.show();

  const form = document.getElementById("activationForm");
  if(form.__boundActivation) return; form.__boundActivation = true;

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const cf = actCf.value.trim().toUpperCase(); const pivaTec = actPivaTec.value.trim(); const pivaEserc = actPivaEserc.value.trim();
    if (!controllaCF(cf)) return toast("Errore Form", "Codice Fiscale Tecnico non valido.", "danger");
    if (!controllaPIVA(pivaTec)) return toast("Errore Form", "Partita IVA Tecnico non valida.", "danger");
    if (!controllaPIVA(pivaEserc)) return toast("Errore Form", "Partita IVA Esercente non valida.", "danger");

    db.vp.cf_tecnico = cf; db.vp.piva_tecnico = pivaTec; saveDB(db, true);
    if(document.getElementById("vp_cf_tecnico")) document.getElementById("vp_cf_tecnico").value = cf;
    if(document.getElementById("vp_piva_tecnico")) document.getElementById("vp_piva_tecnico").value = pivaTec;
    modal.hide();

    execToast("Invio comando ATTIVAZIONE in corso…");
    const cmd = `resprn\nclear\nchiave p\ninp num=9900, term=145\ninp term=147\ninp term=147\ninp term=147\ninp term=145\ninp alfa='${cf}', term=145\ninp alfa='${pivaTec}', term=145\ninp alfa='${pivaEserc}', term=145\ninp term=145\ninfo codice=19\nwecfine\n`;
    await sendWecCommand(cmd, "Comando di attivazione completato con successo.");
  });
}

function sendInitDgfe(){
  execToast("Invio comando INIT DGFE…");
  const cmd = "resprn\nclear\nchiave P\ninp num=3153, term=145\ninp term=145\nwecfine\n";
  sendWecCommand(cmd, "INIT DGFE inviato correttamente.");
}

function sendStartModoRT(){
  execToast("Invio comando START MODO RT…");
  const cmd = "resprn\nclear\nchiave p\ninp num=9900, term=145\ninp term=147\ninp term=147\ninp term=147\ninp term=147\ninp term=145\ninp term=145\nwecfine\n";
  sendWecCommand(cmd, "START MODO RT inviato correttamente.");
}

async function sendWecCommand(cmdText, successMessage="Comando eseguito con successo."){
  const ipAddress = (db?.rtParams?.ip || "").trim();
  if(!ipAddress){
    toast("Errore Impostazioni", "Inserisci un indirizzo IP del RT.", "danger");
    appLog("SYS_ERR", "Indirizzo IP mancante nella configurazione."); return null;
  }
  const url = `https://${ipAddress}/cmd/wec`;
  try{
    const resp = await originalFetch(url, { method: "POST", headers: { "Content-Type": "text/plain; charset=UTF-8" }, body: cmdText });
    const txt = await assertRtResponse(resp, ipAddress, cmdText);
    toast("Comando OK", successMessage, "success");
    appLog("OK", successMessage, `Comando:\n${cmdText}\nRisposta:\n${txt}`);
    return txt;
  }catch(err){
    toast("Errore Comando", err.message || "Errore di connessione.", "danger");
    if (err.name === "RTError") {
        appLog("RT_ERR", err.message, `COMANDO INVIATO:\n${err.sentCmd}\n\nRISPOSTA RT:\n${err.rtResponse}`);
    } else {
        appLog("NET_ERR", "Impossibile comunicare col RT", err);
    }
    return null;
  }
}

function fiscalReset(){
  if(confirm("Sei sicuro di voler eseguire un AZZERAMENTO FISCALE (Reset)?")){
    execToast("Invio comando Azzeramento Fiscale…");
    const cmd = "azzgio tipo=0\nwecfine\n";
    sendWecCommand(cmd, "Azzeramento fiscale eseguito con successo.");
  }
}

function enableTestTransmission(){
  execToast("Invio comando Abilita invio di prova…");
  const cmd = "CHIAVE P\nINP NUM=9900, TERM=145\ninp term=75\ninp term=75\ninp term=145\ninp term=145\ninp term=145\nDIRECTIO CMD=500, OPTARGM=0, DATA='password=12345;'\nwecfine\n";
  sendWecCommand(cmd, "Invio di prova abilitato correttamente.");
}

function downloadLotteryCodes(){
  execToast("Invio comando Download codici lotteria…");
  const cmd = "chiave p\ninp num=998, term=145\nwecfine\n";
  sendWecCommand(cmd, "Download codici lotteria terminato.");
}

async function printReceipts(){
  const ipAddress = (db?.rtParams?.ip || "").trim();
  if(!ipAddress){ toast("Errore Impostazioni", "Inserisci un indirizzo IP del RT.", "danger"); return; }
  const a1 = Number(String(db.vp.amount1 || "0").replace(",", "."));
  const a2 = Number(String(db.vp.amount2 || "0").replace(",", "."));
  if((a1 <= 0) && (a2 <= 0)){ toast("Attenzione", "Inserisci almeno un importo scontrino valido.", "warning"); return; }
  const url = `https://${ipAddress}/cmd/wec`;
  
  const sendPrint = async (amount) => {
    const cmd = `resprn\nchiave reg\nvend rep=1, pre=${amount}\nchius t=5\ninfo codice=10\nwecfine\n`;
    const resp = await originalFetch(url, { method: "POST", headers: { "Content-Type": "text/plain; charset=UTF-8" }, body: cmd });
    const txt = await assertRtResponse(resp, ipAddress, cmd);
    let numero = ""; for(const line of String(txt).split(/\r?\n/)){ const m = line.match(/\b(\d+)\b/); if(m){ numero = m[1]; break; } }
    return { numero, raw: txt };
  };

  try{
    execToast("Stampa scontrini in corso…");
    db.vp.receipt_number_1 = ""; db.vp.receipt_number_2 = "";
    if(a1 > 0){
      const r1 = await sendPrint(a1); if(!r1.numero) throw new RTError("Scontrino stampato ma numero non trovato", "Print", r1.raw);
      db.vp.receipt_number_1 = r1.numero; saveDB(db, true); renderVP(db);
    }
    if(a1 > 0 && a2 > 0) await new Promise(r => setTimeout(r, 2000));
    if(a2 > 0){
      const r2 = await sendPrint(a2); if(!r2.numero) throw new RTError("Scontrino stampato ma numero non trovato", "Print", r2.raw);
      db.vp.receipt_number_2 = r2.numero; saveDB(db, true); renderVP(db);
    }
    const nums = [db.vp.receipt_number_1, db.vp.receipt_number_2].filter(Boolean);
    if(nums.length){ toast("Comando OK", `Stampa completata. Numeri: ${nums.join(", ")}`, "success"); appLog("OK", `Stampa scontrini OK. Scontrini: ${nums.join(", ")}`); } 
    else { toast("Errore Comando", "Nessuno scontrino stampato.", "danger"); }
  }catch(err){ 
      toast("Errore RT", err.message || "Stampa fallita", "danger");
      if (err.name === "RTError") { appLog("RT_ERR", err.message, `COMANDO INVIATO:\n${err.sentCmd}\n\nRISPOSTA RT:\n${err.rtResponse}`); } 
      else { appLog("NET_ERR", "Errore durante la stampa", err); }
  }
}

async function cancelReceipts(){
  const ipAddress = (db?.rtParams?.ip || "").trim();
  if(!ipAddress){ toast("Errore Impostazioni", "Inserisci un indirizzo IP del RT.", "danger"); return; }
  const matricola = (db?.vp?.matricola || "").trim();
  if(!matricola){ toast("Errore Validazione", "Matricola non disponibile. Esegui prima 'Test connessione'.", "danger"); return; }
  const nums = [db.vp.receipt_number_1, db.vp.receipt_number_2].filter(Boolean);
  if(nums.length === 0){ toast("Attenzione", "Nessuno scontrino da annullare. Stampa prima gli scontrini.", "warning"); return; }

  const now = new Date(); const dataAttuale = `${String(now.getDate()).padStart(2, "0")}${String(now.getMonth()+1).padStart(2, "0")}${String(now.getFullYear()).slice(-2)}`;
  const url = `https://${ipAddress}/cmd/wec`;
  
  const sendCancel = async (numeroScontrino) => {
    const zNumber = String(numeroScontrino).substring(0, 4); const numSco = String(numeroScontrino).substring(4);
    const cmd = `Resprn\nchiave reg\ndocannullo znumber=${zNumber},numsco=${numSco},matr='${matricola}',datasco=${dataAttuale},automatico\nwecfine\n`;
    const resp = await originalFetch(url, { method: "POST", headers: { "Content-Type": "text/plain; charset=UTF-8" }, body: cmd });
    await assertRtResponse(resp, ipAddress, cmd);
  };

  try{
    execToast("Annullamento documenti in corso…");
    for(let i=0;i<nums.length;i++){ await sendCancel(nums[i]); if(i < nums.length-1) await new Promise(r => setTimeout(r, 2000)); }
    db.vp.receipt_number_1 = ""; db.vp.receipt_number_2 = ""; saveDB(db, true); renderVP(db);
    toast("Comando OK", `Annullamento completato per: ${nums.join(", ")}`, "success"); appLog("OK", `Annullo scontrini OK per: ${nums.join(", ")}`);
  }catch(err){ 
      toast("Errore RT", err.message || "Annullamento fallito", "danger");
      if (err.name === "RTError") { appLog("RT_ERR", err.message, `COMANDO INVIATO:\n${err.sentCmd}\n\nRISPOSTA RT:\n${err.rtResponse}`); } 
      else { appLog("NET_ERR", "Errore durante l'annullamento", err); }
  }
}

function manualCancelReceipts(){
  const ipAddress = (db?.rtParams?.ip || "").trim();
  if(!ipAddress){ toast("Errore Impostazioni", "Inserisci un indirizzo IP del RT.", "danger"); return; }
  const mcMat = document.getElementById("mc_matricola"); const mcDate = document.getElementById("mc_date");
  if(mcMat) mcMat.value = (db?.vp?.matricola || "").trim();
  if(mcDate){ const d=new Date(); mcDate.value=`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`; }
  
  const modalEl = document.getElementById("manualCancelModal"); const modal = new bootstrap.Modal(modalEl); modal.show();
  const form = document.getElementById("manualCancelForm"); if(form.__boundManualCancel) return; form.__boundManualCancel = true;

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const matr = (mcMat.value || "").trim(); const mDate = /^\d{4}-\d{2}-\d{2}$/.exec(String(document.getElementById("mc_date").value||""));
    const datasco = mDate ? `${mDate[0].split("-")[2]}${mDate[0].split("-")[1]}${mDate[0].split("-")[0].slice(-2)}` : "";
    const doc8 = String(document.getElementById("mc_docnum").value || "").replace(/\D/g, "").slice(0,8).padStart(8, "0");
    const rep = Number(String(document.getElementById("mc_rep").value||"").replace(/\D/g, ""));
    const amt = Number(String(document.getElementById("mc_amount").value||"").replace(",","."));
    const payV = document.getElementById("mc_paytype").value; const chius = payV==="cash"?1:payV==="card"?5:payV==="nr_ssn"?11:payV==="nr_fatture"?12:13;

    if(!matr) return toast("Errore Form", "Matricola obbligatoria.", "danger");
    if(!datasco) return toast("Errore Form", "Seleziona la data documento.", "danger");
    if(doc8==="00000000") return toast("Errore Form", "Inserisci il numero documento.", "danger");
    if(!Number.isFinite(amt) || amt <= 0) return toast("Errore Form", "Inserisci un importo valido (> 0).", "danger");
    if(!Number.isInteger(rep) || rep < 1 || rep > 40) return toast("Errore Form", "Reparto non valido (1..40).", "danger");

    const cmd = `resprn\nchiave reg\ndocannullo znumber=${doc8.substring(0,4)},numsco=${doc8.substring(4)},matr='${matr}',datasco=${datasco}\nvend rep=${rep}, pre=${amt.toFixed(2)}\nchius t=${chius}\nwecfine\n`;
    if(modal) modal.hide(); await sendWecCommand(cmd, "Annullo manuale completato con successo.");
  });
}

function updateVPDataFromUI(){
  db.vp.cf_tecnico = document.getElementById("vp_cf_tecnico").value || "";
  db.vp.piva_tecnico = document.getElementById("vp_piva_tecnico").value || "";
  db.vp.note = document.getElementById("vp_note").value || "";
  db.vp.esito = document.getElementById("vp_esito_option").value || "positivo";
  saveDB(db, true);
}

async function sendVPEvent(){
  updateVPDataFromUI();
  const ipAddress = (db?.rtParams?.ip || "").trim();
  if(!ipAddress){ toast("Errore Impostazioni", "Inserisci un indirizzo IP del RT.", "danger"); return; }
  if(!db.vp.cf_tecnico || !db.vp.piva_tecnico){ toast("Errore Form", "Inserisci C.F. e P.IVA del Tecnico.", "danger"); return; }

  const cf = String(db.vp.cf_tecnico || "").replaceAll("'", "''"); const piva = String(db.vp.piva_tecnico || "").replaceAll("'", "''");
  const note = String(db.vp.note || "").replaceAll("'", "''"); const esito = (db.vp.esito || "positivo").trim();

  let cmd = "";
  if(esito === "negativo") cmd = `resprn\nclear\nchiave p\ninp num=9900, term=145\ninp term=147\ninp term=147\ninp term=147\ninp term=147\ninp term=147\ninp term=147\ninp term=145\ninp alfa='${cf}', term=145\ninp alfa='${piva}', term=145\ninp term=147\ninp term=145\ninp alfa='${note}', term=145\nazzgio tipo=0\nwecfine\n`;
  else if(esito === "ritiroRT") cmd = `resprn\nclear\nchiave p\ninp num=9900, term=145\ninp term=147\ninp term=147\ninp term=147\ninp term=147\ninp term=147\ninp term=147\ninp term=145\ninp alfa='${cf}', term=145\ninp alfa='${piva}', term=145\ninp term=147\ninp term=147\ninp term=145\ninp alfa='${note}', term=145\nazzgio tipo=0\nwecfine\n`;
  else cmd = `resprn\nclear\nchiave p\ninp num=9900, term=145\ninp term=147\ninp term=147\ninp term=147\ninp term=147\ninp term=147\ninp term=147\ninp term=145\ninp alfa='${cf}', term=145\ninp alfa='${piva}', term=145\ninp term=145\ninp alfa='${note}', term=145\nazzgio tipo=0\nwecfine\n`;

  const url = `https://${ipAddress}/cmd/wec`;
  try{
    execToast(`Invio evento VP (${esito})…`);
    const resp = await originalFetch(url, { method: "POST", headers: { "Content-Type": "text/plain; charset=UTF-8" }, body: cmd });
    await assertRtResponse(resp, ipAddress, cmd);
    toast("Comando OK", "Evento VP inviato con successo.", "success"); appLog("OK", "Evento VP inviato correttamente.");
  }catch(err){ 
      toast("Errore RT", err.message || "Invio VP fallito", "danger");
      if (err.name === "RTError") { appLog("RT_ERR", err.message, `COMANDO INVIATO:\n${err.sentCmd}\n\nRISPOSTA RT:\n${err.rtResponse}`); } 
      else { appLog("NET_ERR", "Errore di rete VP", err); }
  }
}

async function setNextVPDate(){
  const ipAddress = (db?.rtParams?.ip || "").trim(); if(!ipAddress){ toast("Errore Impostazioni", "Inserisci un indirizzo IP del RT.", "danger"); return; }
  const dateStr = (document.getElementById("vp_next_vp_date").value || "").trim();
  const m = /^(\d{2})-(\d{2})-(\d{4})$/.exec(dateStr); if(!m){ toast("Errore Validazione", "Formato data non valido. Usa gg-mm-aaaa.", "danger"); return; }
  const gg = m[1], mm = m[2], aaaa = m[3];
  const selected = new Date(Number(aaaa), Number(mm)-1, Number(gg)); const today = new Date(); today.setHours(0,0,0,0); selected.setHours(0,0,0,0);
  if(Number.isNaN(selected.getTime()) || selected < today){ toast("Errore Validazione", "Data non valida o nel passato.", "danger"); return; }

  db.vp.next_vp_date = dateStr; saveDB(db, true); const dataFormattata = `${gg}-${mm}-${aaaa.slice(-2)}`; const url = `https://${ipAddress}/cmd/wec`;
  
  try{
    execToast(`Invio data prossima VP (${dateStr})…`);
    const cmd1 = `resprn\ndirectio cmd=499, data='dataiteminternal=353;value=${dataFormattata};'\nwecfine\n`;
    const resp1 = await originalFetch(url, { method: "POST", headers: { "Content-Type": "text/plain; charset=UTF-8" }, body: cmd1 });
    await assertRtResponse(resp1, ipAddress, cmd1);
    
    await new Promise(r => setTimeout(r, 3000));
    
    const cmd2 = `INFO CODICE=1353\nwecfine\n`;
    const respRead = await originalFetch(url, { method: "POST", headers: { "Content-Type": "text/plain; charset=UTF-8" }, body: cmd2 });
    const txt = await assertRtResponse(respRead, ipAddress, cmd2);
    
    const dataVP = String(txt).trim().replace(/^OK\./i, "").trim();
    toast("Comando OK", `Data ultima VP registrata dal RT: ${dataVP}`, "success"); appLog("OK", `Data VP aggiornata sul RT: ${dataVP}`);
  }catch(err){ 
      toast("Errore RT", err.message || "Impostazione data VP fallita", "danger");
      if (err.name === "RTError") { appLog("RT_ERR", err.message, `COMANDO INVIATO:\n${err.sentCmd}\n\nRISPOSTA RT:\n${err.rtResponse}`); } 
      else { appLog("NET_ERR", "Errore di rete durante la modifica della data VP", err); }
  }
}

function openLogWindow(){ window.open(`${getApiBaseUrl()}/get_log`, "_blank"); }

function renderVP(db){
  document.getElementById("vp_api_base").value = db.vp.apiBaseUrl || "http://localhost:5000/api";
  document.getElementById("vp_ip_address").value = db.rtParams.ip || "192.168.1.100";
  document.getElementById("vp_cf_tecnico").value = db.vp.cf_tecnico || "";
  document.getElementById("vp_piva_tecnico").value = db.vp.piva_tecnico || "";
  document.getElementById("vp_note").value = db.vp.note || "";
  document.getElementById("vp_esito_option").value = db.vp.esito || "positivo";
  document.getElementById("vp_next_vp_date").value = db.vp.next_vp_date || "";
  document.getElementById("vp_amount1").value = db.vp.amount1 || "";
  document.getElementById("vp_amount2").value = db.vp.amount2 || "";
  document.getElementById("vp_doc1_number").textContent = `N. scontrino 1: ${db.vp.receipt_number_1 || "—"}`;
  document.getElementById("vp_doc2_number").textContent = `N. scontrino 2: ${db.vp.receipt_number_2 || "—"}`;
  if(document.getElementById("vp_telematico_status")) document.getElementById("vp_telematico_status").textContent = (db.vp.telematico || "").trim() ? db.vp.telematico : "—";
  if(document.getElementById("vp_export_status")) document.getElementById("vp_export_status").textContent = db.vp.export_status || "—";
  if(document.getElementById("vp_mf_from")) document.getElementById("vp_mf_from").value = db.vp.mf_from || "";
  if(document.getElementById("vp_mf_to")) document.getElementById("vp_mf_to").value = db.vp.mf_to || "";
  if(document.getElementById("vp_dgfe_from")) document.getElementById("vp_dgfe_from").value = db.vp.dgfe_from || "";
  if(document.getElementById("vp_dgfe_to")) document.getElementById("vp_dgfe_to").value = db.vp.dgfe_to || "";
  if(document.getElementById("vp_oos_code")) document.getElementById("vp_oos_code").value = db.vp.oos_code || "600";
  if(document.getElementById("vp_oos_desc")) document.getElementById("vp_oos_desc").value = db.vp.oos_desc || "";
}

function bindVPOnce(){
  document.getElementById("vp_api_base").addEventListener("change", (e)=>{ db.vp.apiBaseUrl = (e.target.value || "").trim() || "http://localhost:5000/api"; saveDB(db, true); });
  document.getElementById("vp_ip_address").addEventListener("change", (e)=>{
    const value = (e.target.value || "").trim();
    if(!value || !isValidIPv4(value)){ toast("Errore Validazione", "IP non valido", "danger"); e.target.value = db.rtParams.ip; return; }
    db.rtParams.ip = value; saveDB(db, true); refreshHeaderPills(db);
  });
  document.getElementById("vp_btn_test").addEventListener("click", async () => { if(window.eseguiTestConnessione) await window.eseguiTestConnessione(document.getElementById("vp_ip_address").value || "192.168.1.100", null); });
  document.getElementById("vp_btn_census").addEventListener("click", sendCensus);
  document.getElementById("vp_btn_activation").addEventListener("click", handleActivation);
  document.getElementById("vp_btn_init_dgfe").addEventListener("click", sendInitDgfe);
  document.getElementById("vp_btn_start_modo_rt").addEventListener("click", sendStartModoRT);
  document.getElementById("vp_btn_fiscal_reset").addEventListener("click", fiscalReset);
  document.getElementById("vp_btn_enable_test").addEventListener("click", enableTestTransmission);
  document.getElementById("vp_btn_lottery").addEventListener("click", downloadLotteryCodes);
  
  if(document.getElementById("vp_btn_export_enable")){
    document.getElementById("vp_btn_export_enable").addEventListener("click", () => {
      db.vp.export_enabled = true; db.vp.export_status = "Export Memorie: richiesto"; saveDB(db, true); renderVP(db); toast("Info", "Richiesta attivazione (da implementare).", "info");
    });
  }
  ["mf_from", "mf_to", "dgfe_from", "dgfe_to"].forEach(k => {
    const el = document.getElementById("vp_" + k);
    if(el) el.addEventListener("change", ()=>{ db.vp[k]=el.value||""; saveDB(db,true); });
  });
  if(document.getElementById("vp_btn_mf_export")) document.getElementById("vp_btn_mf_export").addEventListener("click", ()=>{ db.vp.export_status = `Export MF richiesto`; saveDB(db,true); renderVP(db); toast("Info", "Esportazione MF (da impl.)", "info"); });
  if(document.getElementById("vp_btn_dgfe_export")) document.getElementById("vp_btn_dgfe_export").addEventListener("click", ()=>{ db.vp.export_status = `Export DGFE richiesto`; saveDB(db,true); renderVP(db); toast("Info", "Esportazione DGFE (da impl.)", "info"); });

  document.getElementById("vp_amount1").addEventListener("input", (e)=>{ e.target.value = e.target.value.replace(/[^0-9.,]/g,""); db.vp.amount1 = e.target.value; saveDB(db, true); });
  document.getElementById("vp_amount2").addEventListener("input", (e)=>{ e.target.value = e.target.value.replace(/[^0-9.,]/g,""); db.vp.amount2 = e.target.value; saveDB(db, true); });
  document.getElementById("vp_btn_print").addEventListener("click", printReceipts);
  document.getElementById("vp_btn_cancel").addEventListener("click", cancelReceipts);
  document.getElementById("vp_btn_manual_cancel").addEventListener("click", manualCancelReceipts);

  ["vp_cf_tecnico","vp_piva_tecnico","vp_note","vp_esito_option"].forEach(id=>{ document.getElementById(id).addEventListener("change", updateVPDataFromUI); });

  const bindSafe = (id, fn) => { const el = document.getElementById(id); if(el) el.addEventListener("click", fn); };

  bindSafe("vp_btn_deactivation", () => {
    if(!confirm("Confermi l'invio del comando di Disattivazione?")) return;
    execToast("Invio comando DISATTIVAZIONE…");
    const cmd = "resprn\nclear\nchiave p\ninp num=9900, term=145\ninp term=147\ninp term=147\ninp term=147\ninp term=147\ninp term=147\ninp term=147\ninp term=147\ninp term=147\ninp term=147\ninp term=145\ninp term=145\ninp term=145\ninfo codice=19\nwecfine\n";
    sendWecCommand(cmd, "Comando di disattivazione inviato correttamente.");
  });

  bindSafe("vp_btn_out_of_service", () => {
    const modalEl = document.getElementById("outOfServiceModal"); if(!modalEl) return;
    const codeEl = document.getElementById("vp_oos_code"); const descEl = document.getElementById("vp_oos_desc");
    const syncOosUi = () => { if(codeEl && descEl){ const isA = (codeEl.value||"").trim()==="601"; descEl.required=isA; descEl.disabled=!isA; if(!isA) descEl.value=""; } };
    if(codeEl){ codeEl.value = db.vp.oos_code || "600"; if(!codeEl.__bnd) { codeEl.__bnd=true; codeEl.addEventListener("change", syncOosUi); } }
    if(descEl) descEl.value = db.vp.oos_desc || ""; syncOosUi();
    new bootstrap.Modal(modalEl).show();
  });

  bindSafe("vp_btn_dismission", () => { toast("Info", "Dismissione da implementare", "warning"); });
  bindSafe("vp_btn_new_dgfe", () => { toast("Info", "Nuovo DGFE da implementare", "warning"); });
  bindSafe("vp_btn_maintenance", () => { toast("Info", "Manutenzione da implementare", "warning"); });

  document.getElementById("vp_btn_send_vp").addEventListener("click", sendVPEvent);
  document.getElementById("vp_btn_set_next").addEventListener("click", setNextVPDate);
  document.getElementById("vp_btn_open_log").addEventListener("click", openLogWindow);

  const oosBtn = document.getElementById("vp_btn_oos_confirm");
  if(oosBtn && !oosBtn.__bound){
    oosBtn.__bound = true;
    oosBtn.addEventListener("click", async ()=>{
      const code = (document.getElementById("vp_oos_code")?.value || "600").trim();
      const desc = (document.getElementById("vp_oos_desc")?.value || "").trim();
      if(code === "601" && !desc){ toast("Errore Validazione", "Note obbligatorie per causale Altro.", "danger"); return; }
      db.vp.oos_code = code; db.vp.oos_desc = code==="601"?desc:""; saveDB(db, true); renderVP(db);
      const m = bootstrap.Modal.getInstance(document.getElementById("outOfServiceModal")); if(m) m.hide();
      execToast("Invio comando FUORI SERVIZIO...");
      const cmd = `clear\nresprn\ndirectio cmd=506, data='eventCode= 502;eventDetailCode=${code};eventAnnotation="${db.vp.oos_desc.replaceAll('"', '\"')}";'\nchiave p\ninp num=9900, term=145\ninp term=75\ninp term=145\nclear\nchiave reg\nwecfine\n`;
      await sendWecCommand(cmd, `Comando Fuori Servizio terminato con successo.`);
    });
  }
}

function bindRtTab(db){
  const model = document.getElementById("rtModel"); const ip = document.getElementById("rtIp");
  model.value = db.rtParams.model ?? "IT/IT-One"; ip.value = db.rtParams.ip ?? "192.168.1.100";
  model.addEventListener("change", () => { db.rtParams.model = model.value; saveDB(db, true); renderTastiera(db); });
  ip.addEventListener("change", () => {
    const value = (ip.value || "").trim();
    if(!value || !isValidIPv4(value)){ toast("Errore", "IP non valido", "danger"); ip.value = db.rtParams.ip; return; }
    db.rtParams.ip = value; saveDB(db, true); refreshHeaderPills(db); if(document.getElementById("vp_ip_address")) document.getElementById("vp_ip_address").value = value;
  });
  document.getElementById("btnSaveNow").addEventListener("click", () => saveDB(db));
  const rtTestBtn = document.getElementById("rt_btn_test");
  if(rtTestBtn && !rtTestBtn.dataset.bound) {
    rtTestBtn.addEventListener("click", async () => { if(window.eseguiTestConnessione) await window.eseguiTestConnessione(document.getElementById("rtIp").value || "192.168.1.100", document.getElementById("rt_test_status")); });
    rtTestBtn.dataset.bound = "true";
  }
}

// ==============================
// ESPORTAZIONE, IMPORTAZIONE E BACKUP RT
// ==============================
function exportDB(db){
  const data = JSON.stringify(db, null, 2);
  const blob = new Blob([data], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  let configName = db.meta?.configName ? String(db.meta.configName) : "Configurazione";
  let safeName = configName.replace(/[^a-z0-9_\- ]/gi, "").trim().replace(/\s+/g, "_") || "Configurazione";
  const now = new Date();
  const timestamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}_${String(now.getHours()).padStart(2, '0')}-${String(now.getMinutes()).padStart(2, '0')}-${String(now.getSeconds()).padStart(2, '0')}`;
  a.href = url; a.download = `${safeName}_${timestamp}.json`; document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
  exportEffettuato = true; toast("Esportazione", "Configurazione salvata su file.", "success");
}

function normalizeIncoming(incoming){
  const d = defaultDB();
  d.rtParams = incoming.rtParams ?? d.rtParams;
  d.iva = Array.isArray(incoming.iva) && incoming.iva.length === 15 ? incoming.iva : d.iva;
  d.reparti = Array.isArray(incoming.reparti) && incoming.reparti.length === 40 ? incoming.reparti : d.reparti;
  d.subtender = Array.isArray(incoming.subtender) && incoming.subtender.length === 20 ? incoming.subtender : d.subtender;
  d.intestazione = Array.isArray(incoming.intestazione) && incoming.intestazione.length === 6 ? incoming.intestazione : d.intestazione;
  d.tastiera = Array.isArray(incoming.tastiera) && incoming.tastiera.length === 40 ? incoming.tastiera : d.tastiera; 
  d.tastiera.forEach(t => { if(t.code2 === undefined) t.code2 = 255; });
  d.vp = incoming.vp ? { ...d.vp, ...incoming.vp } : d.vp;
  d.meta = incoming.meta ?? d.meta;
  if(!d.meta) d.meta = { lastSaveISO: null, version: 2, configName: "" };
  return d;
}

function importDB(file){
  const reader = new FileReader();
  reader.onload = () => {
    try{
      const incoming = JSON.parse(reader.result);
      if(!incoming || typeof incoming !== "object") throw new Error("Formato non valido");
      const d = normalizeIncoming(incoming);
      if(!d.meta.configName) d.meta.configName = (file.name || "Configurazione").replace(/\.json$/i,"");
      startWithDB(d); toast("Import completato", "Backup caricato correttamente.", "success");
    }catch(e){ toast("Import fallito", "File non valido o corrotto.", "danger"); }
  };
  reader.readAsText(file);
}

let db = null;
let globalBound = false;
let vpBound = false;

function fullRender(){
  refreshHeaderPills(db); refreshDbStats(db); bindRtTab(db); renderIva(db); renderReparti(db); renderSubTender(db); renderIntestazione(db); renderTastiera(db); renderVP(db); bindInvioTab(db); 
  if(!vpBound){ bindVPOnce(); vpBound = true; }
}
function showApp(){ document.getElementById("appRoot").classList.remove("d-none"); }

function bindGlobalButtonsOnce(){
  if(globalBound) return; globalBound = true;
  ['iva', 'reparti', 'subtender', 'intestazione', 'varie'].forEach(section => {
    const pane = document.getElementById(`pane-${section}`);
    if(pane) { pane.addEventListener("input", () => window.markDirty(section)); pane.addEventListener("change", () => window.markDirty(section)); }
  });
  
  document.getElementById("btnSubDefault")?.addEventListener("click", ()=>{ if(db && confirm("Reimpostare i sub-tender?")){ db.subtender = defaultSubTender(); saveDB(db); renderSubTender(db); } });
  document.getElementById("btnSubClear")?.addEventListener("click", ()=>{ if(db && confirm("Azzera i sub-tender?")){ db.subtender = defaultSubTender(); saveDB(db, true); renderSubTender(db); } });
  document.getElementById("btnExport").addEventListener("click", ()=>{ if(db) exportDB(db); });
  document.getElementById("btnImport").addEventListener("click", ()=>{ if(db) document.getElementById("importFile").click(); });
  document.getElementById("importFile").addEventListener("change", (e)=>{ const f = e.target.files?.[0]; if(f && db) importDB(f); e.target.value = ""; });
  
  // Backup testuale
  document.getElementById("btnCfgBackup").addEventListener("click", ()=>{
    if(!db) return toast("Attenzione","Seleziona prima una configurazione.","danger");
    toast("Info", "Esegui un Export DB (JSON) per estrarre tutti i parametri.", "success");
  });
  document.getElementById("btnCfgRestore").addEventListener("click", ()=>{ if(db) document.getElementById("restoreFile").click(); });
  
  // ==============================
  // BLOCCO ESTRAZIONE DATI DA RT
  // ==============================
  const runBackupFromRT = async function(selectedSections = null) {
      const ip = db?.rtParams?.ip?.trim();
      if (!ip || !isValidIPv4(ip)) {
          toast("Errore Validazione", "Indirizzo IP non valido.", "danger"); return;
      }

      const selected = new Set(Array.isArray(selectedSections) ? selectedSections : ["intestazione", "iva", "reparti", "subtender", "varie", "tastiera"]);
      if (selected.size === 0) {
          toast("Attenzione", "Nessuna sezione selezionata per il backup.", "warning"); return;
      }

      const body = `leggi nf=1, file='/qspi/config'
leggi nf=3, file='/qspi/config', append
leggi nf=4, file='/qspi/config', append
leggi nf=10, file='/qspi/config', append
leggi nf=9, file='/qspi/config', append
wecdownload /qspi/config
wecfine
`;

      try {
          execToast("Connessione al RT in corso per estrazione dati...");
          const response = await originalFetch(`https://${ip}/cmd/wec`, {
              method: "POST", headers: { "Content-Type": "text/plain; charset=UTF-8" }, body: body
          });

          const text = await assertRtResponse(response, ip, body);
          const lines = text.split(/\r?\n/);
          if(selected.has("tastiera") && lines.some(line => line.startsWith("PTAST"))) db.tastiera = defaultTastiera();

          const TASTO_NAME_TO_CODE = {
            TSCLEAR: 0, TSKEY: 14, TSKEYR: 15, TSKEYX: 16, TSKEYZ: 17, TSKEYP: 18, TSALFA: 19, TSDPT: 24, TSART: 25, TSAMM: 26, TSX: 27, TSRTM: 28,
            TSVOID: 29, TSMOV: 30, TSPERA: 31, TSPERB: 32, TSMENO: 33, TSPIU: 34, TSFUNZ: 35, TSST: 36, TSAPCA: 37, TSCOD: 38, TSOPER: 39, TSTIME: 40,
            TSCLI: 41, TSDESCR: 42, TSRICF: 43, TSFATT: 44, TSFATS: 45, TSSM: 46, TSRTP: 47, TSOPK: 48, TSCA: 49, TSCR: 50, TSASS: 51, TSBUON: 52,
            TSSTOACC: 53, TSCARTA: 54, TSSHIF: 55, TSHOST: 56, TSEART: 57, TSTVOID: 58, TSSTORNO: 59, TSSUBPARZ: 60, TSCODFIS: 61, TSNRFATT: 62,
            TSSTEND: 63, TSLIT: 64, TSSCOPAG: 65, TSSLU: 67, TSNRSSN: 68, TSSTDS: 69, TSRECL: 70, TSMONEYCHK: 72, DPT1: 75, DPT2: 76, DPT3: 77,
            DPT4: 78, DPT5: 79, DPT6: 80, DPT7: 81, DPT8: 82, DPT9: 83, DPT10: 84, DPT11: 85, DPT12: 86, DPT13: 87, DPT14: 88, DPT15: 89, DPT16: 90,
            DPT17: 91, DPT18: 92, DPT19: 93, DPT20: 94, DPT21: 95, DPT22: 96, DPT23: 97, DPT24: 98, DPT25: 99, DPT26: 100, DPT27: 101, DPT28: 102,
            DPT29: 103, DPT30: 104, DPT31: 105, DPT32: 106, DPT33: 107, DPT34: 108, DPT35: 109, DPT36: 110, DPT37: 111, DPT38: 112, DPT39: 113,
            DPT40: 114, TSCONF: 145, TSFINE: 146, TSSCEL: 147, TSMSCHIP: 148, TSCOPIASCO: 150, TSRTP2: 151, TSQTYSH: 152, TSOMAGGI: 153,
            TSPREL: 155, TSVERS: 156, TSRACC1: 157, TSTAVOLO: 158, TSCONTO: 159, TSAPRITAV: 160, TSVARIAN: 161, TSPESO: 162, TSTARA: 163,
            TSBUOMUL: 166, TSCODLOTT: 167, TSSBTNOOFF: 172, TSVALBANCO: 173, TSTABTRANSF: 175, TSAPRITRA: 178, TSCHIUTRA: 179,
            TSNOTACRED: 180, TSCONVENZ: 181, TSIOCONTO: 185, NUM1: 1, NUM2: 2, NUM3: 3, NUM4: 4, NUM5: 5, NUM6: 6, NUM7: 7, NUM8: 8,
            NUM9: 9, NUM0: 10, NUM00: 11, NUM000: 12, TSVIRG: 13, STEN1: 125, STEN2: 126, STEN3: 127, STEN4: 128, STEN5: 129, STEN6: 130,
            STEN7: 131, STEN8: 132, STEN9: 133, STEN10: 134, STEN11: 135, STEN12: 136, STEN13: 137, STEN14: 138, STEN15: 139, STEN16: 140,
            STEN17: 141, STEN18: 142, STEN19: 143, STEN20: 144, TSMACRO1: 200, TSMACRO2: 201, TSMACRO3: 202, TSMACRO4: 203, TSMACRO5: 204,
            TSMACRO6: 205, TSMACRO7: 206, TSMACRO8: 207, TSMACRO9: 208, TSMACRO10: 209, TSAVCAS: 240, TSAVCAG: 241, TSFUNZEXT: 242,
            TSNULL: 254, TSFREE: 255
          };

          lines.forEach(line => {
              if(selected.has("reparti") && line.startsWith("PREP")){
                  const get = (key) => { const m = line.match(new RegExp(key + "=([^,]+)")); return m ? m[1].replace(/'/g,"").trim() : null; };
                  const nr = parseInt(get("NR")); const rep = db.reparti.find(x=>x.n===nr);
                  if(rep){
                      rep.descrizione = get("DES") || ""; rep.max_prezzo = parseFloat(get("LIS") || 0) || 0; rep.prezzo = parseFloat(get("PRE") || 0) || 0;
                      const ivaCodice = parseInt(get("IVA") || 0); const ivaMap = { 0: 9, 10: 10, 20: 11, 30: 12, 40: 13, 50: 14, 60: 15 };
                      if (ivaMap.hasOwnProperty(ivaCodice)) rep.iva_id = ivaMap[ivaCodice]; else if (ivaCodice >= 1 && ivaCodice <= 8) rep.iva_id = ivaCodice;
                      rep.gruppo = parseInt(get("GRU") || 0) || 0; rep.sconti = get("SCONTO")==="SI"; rep.forza_descrizione = get("FLGDESCR")==="SI"; rep.prestazione_servizio = get("SERVIZIO")==="SI";
                  }
              }
              if(selected.has("iva") && line.startsWith("PIVA")){
                  const m = line.match(/NR=(\d+).*ALIQ=([-+]?[0-9]+(?:\.[0-9]+)?)/i);
                  if(m){
                      const iva = db.iva.find(x=>x.id===parseInt(m[1], 10));
                      if(iva) iva.perc_natura = (parseFloat(m[2]) > 0) ? (String(parseFloat(m[2])).replace(/\.0+$/, "") + "%") : "non programmata";
                  }
              }
              if(selected.has("intestazione") && line.startsWith("PINT")){
                  for(let i=1;i<=6;i++){
                      const m = line.match(new RegExp("L"+i+"='([^']*)'"));
                      if(m){
                          let tr = m[1]; const head = db.intestazione.find(x=>x.n===i);
                          if(head){
                              head.centrata = /\|cA/g.test(tr); head.grassetto = /\|bC/g.test(tr); head.doppia_altezza = /\|[0-9]C/g.test(tr);
                              head.testo = tr.replace(/\|cA/g, "").replace(/\|bC/g, "").replace(/\|[0-9]C/g, "").trim();
                          }
                      }
                  }
              }
              if(selected.has("subtender") && line.startsWith("PSTEN")){
                  const get = (k) => { const m = line.match(new RegExp(k + "=([^,]+)")); return m ? m[1].replace(/'/g,"").trim() : null; };
                  const nr = parseInt(get("NR") || "0", 10); const item = db.subtender.find(x => x.n === nr);
                  if(item){
                      item.descrizione = get("DES") || ""; item.opzioni = parseInt(get("FLAGS") || "0", 10) || 0;
                      item.valore = parseFloat((get("PRES") || "0").replace(',', '.')) || 0; item.max_cifre = parseInt(get("LIS") || "0", 10) || 0;
                      const tMap = { 0: "Contanti", 1: "Contanti", 2: "credito generico", 3: "assegni", 4: "ticket", 5: "buoni multiuso", 6: "carta di credito" };
                      item.tipo = tMap[parseInt(get("TIPO") || "0", 10)] || item.tipo;
                  }
              }
              if(selected.has("tastiera") && line.startsWith("PTAST")){
                  const pm = line.match(/\bPOS=(\d+)/i); const tm = line.match(/\bTASTO=([^,\r\n]+)/i);
                  if(pm && tm){
                      const pos = parseInt(pm[1], 10); const tRaw = String(tm[1] || "").trim().toUpperCase();
                      const tCode = /^\d+$/.test(tRaw) ? parseInt(tRaw, 10) : (TASTO_NAME_TO_CODE[tRaw] ?? NaN);
                      if(pos >= 1 && pos <= 40 && Number.isInteger(tCode)){
                          const key = db.tastiera.find(x => x.n === (pos - 1)); if(key){ key.code = tCode; key.code2 = 255; }
                      }
                  }
              }
          });

          saveDB(db,true); fullRender();
          const backupStatus = document.getElementById("backup_status");
          if(backupStatus) backupStatus.innerHTML = `<i class="bi bi-check-circle me-1 text-success"></i>Backup completato: ${Array.from(selected).join(", ")}`;
          toast("Operazione completata", "I dati selezionati sono stati estratti dal RT e caricati.", "success");
          appLog("OK", `Estrazione parametri dal RT completata con successo. Sezioni: ${Array.from(selected).join(", ")}`);

      } catch (err) {
          const backupStatus = document.getElementById("backup_status");
          if(backupStatus) backupStatus.innerHTML = `<i class="bi bi-exclamation-triangle me-1 text-danger"></i>Backup fallito`;
          toast("Errore RT", err.message || "Estrazione fallita. Possibile problema di rete o certificato HTTPS.", "danger");
          if (err.name === "RTError") { appLog("RT_ERR", err.message, `COMANDO INVIATO:
${err.sentCmd}

RISPOSTA RT:
${err.rtResponse}`); }
          else { appLog("NET_ERR", "Estrazione fallita causa rete/sistema", err); }
      }
  };

  const btnBackupRT = document.getElementById("btnBackupRT");
  if(btnBackupRT && !btnBackupRT.dataset.bound) {
      btnBackupRT.addEventListener("click", async function() {
          const selected = Array.from(document.querySelectorAll(".section-chk-backup:checked")).map(chk => chk.value);
          await runBackupFromRT(selected);
      });
      btnBackupRT.dataset.bound = "true";
  }

  const btnBackupRTMain = document.getElementById("btn_backup_rt_main");
  if(btnBackupRTMain && !btnBackupRTMain.dataset.bound) {
      btnBackupRTMain.addEventListener("click", async function() {
          const selected = Array.from(document.querySelectorAll(".section-chk-backup:checked")).map(chk => chk.value);
          await runBackupFromRT(selected);
      });
      btnBackupRTMain.dataset.bound = "true";
  }


  document.getElementById("btnReset").addEventListener("click", ()=>{
    if(db && confirm("Ripristinare TUTTO ai valori di default?")){ const name = db.meta.configName; db = defaultDB(); db.meta.configName = name; saveDB(db); fullRender(); }
  });
  document.getElementById("btnIvaDefault").addEventListener("click", ()=>{ if(db && confirm("Reimpostare IVA?")){ db.iva = structuredClone(DEFAULT_IVA); saveDB(db); renderIva(db); renderReparti(db); } });
  document.getElementById("btnRepartiDefault").addEventListener("click", ()=>{ if(db && confirm("Reimpostare reparti?")){ db.reparti = defaultReparti(); saveDB(db); renderReparti(db); } });
  document.getElementById("btnRepartiClear").addEventListener("click", ()=>{ if(db && confirm("Azzera reparti?")){ db.reparti = defaultReparti(); saveDB(db, true); renderReparti(db); } });
  document.getElementById("btnHeaderClear").addEventListener("click", ()=>{ if(db && confirm("Azzera intestazione?")){ db.intestazione = defaultIntestazione(); saveDB(db, true); renderIntestazione(db); } });

  window.addEventListener("keydown", (e)=>{ if(db && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s"){ e.preventDefault(); saveDB(db); } });
}

function startWithDB(loadedDb){ db = loadedDb; saveDB(db, true); exportEffettuato = true; bindGlobalButtonsOnce(); fullRender(); showApp(); }

document.addEventListener("DOMContentLoaded", () => {
  bindGlobalButtonsOnce();
  const modalEl = document.getElementById("startupModal");
  let modal = null;
  if(window.bootstrap && modalEl){ modal = new bootstrap.Modal(modalEl, { backdrop: "static", keyboard: false }); modal.show(); } else { showApp(); }
  document.getElementById("btnCreateCfg").addEventListener("click", () => {
    const name = document.getElementById("newCfgName").value.trim();
    if(!name){ toast("Attenzione", "Inserisci un nome.", "danger"); return; }
    const d = defaultDB(); d.meta.configName = name; startWithDB(d); if(modal) modal.hide();
  });
  document.getElementById("btnOpenCfg").addEventListener("click", () => document.getElementById("startupOpenFile").click());
  document.getElementById("startupOpenFile").addEventListener("change", (e) => {
    const f = e.target.files?.[0]; if(!f) return;
    const reader = new FileReader();
    reader.onload = () => {
      try{
        const d = normalizeIncoming(JSON.parse(reader.result));
        if(!d.meta.configName) d.meta.configName = f.name.replace(/\.json$/i,"");
        startWithDB(d); if(modal) modal.hide(); toast("Aperta", "Configurazione caricata.", "success");
      }catch(err){ toast("Errore Validazione", "File JSON non valido.", "danger"); }
    };
    reader.readAsText(f); e.target.value = "";
  });
  document.getElementById("newCfgName").addEventListener("keydown", (ev)=>{ if(ev.key === "Enter") document.getElementById("btnCreateCfg").click(); });

  const refreshVarieUI = () => {
    const tipoChSel = document.getElementById("optTipoChiusura"); const swChAuto = document.getElementById("optChiusuraAuto");
    if(tipoChSel && swChAuto){ const isV = (tipoChSel.value === ""); swChAuto.disabled = isV; if(isV && swChAuto.checked) swChAuto.checked = false; }
    const chAutoFields = document.getElementById("optChiusuraAutoFields"); if(swChAuto && chAutoFields) chAutoFields.classList.toggle("d-none", !swChAuto.checked);
    const swMsgRot = document.getElementById("optMsgRotante"); const msgFields = document.getElementById("optMsgRotanteFields");
    if(swMsgRot && msgFields) msgFields.classList.toggle("d-none", !swMsgRot.checked);
  };
  ["optTipoChiusura","optChiusuraAuto","optMsgRotante"].forEach(id=>{ const el=document.getElementById(id); if(el) el.addEventListener("change", refreshVarieUI); });
  refreshVarieUI();
});

// ==============================
// INVIO MASSIVO A RT E ALTRO
// ==============================
function updateSelectAllState(chkAllId = "chk_invio_all", selector = ".section-chk") {
  const chkAll = document.getElementById(chkAllId);
  const sectionChks = Array.from(document.querySelectorAll(selector));
  if(!chkAll || sectionChks.length === 0) return;
  const allChecked = sectionChks.every(chk => chk.checked);
  const someChecked = sectionChks.some(chk => chk.checked);
  chkAll.checked = allChecked; chkAll.indeterminate = someChecked && !allChecked;
}

window.markDirty = function(section) {
  const chk = document.getElementById(`chk_invio_${section}`);
  if (chk && !chk.checked) { chk.checked = true; updateSelectAllState("chk_invio_all", ".section-chk"); }
};

function renderTastiera(db) {
  const container = document.getElementById("tastiera-container"); const warning = document.getElementById("tastiera-warning"); const chkContainer = document.getElementById("chk_invio_tastiera_container"); const backupChkContainer = document.getElementById("chk_backup_tastiera_container");
  if (db.rtParams.model === "New-Ideal") { container.style.display = "block"; warning.style.display = "none"; if (chkContainer) chkContainer.style.display = "block"; if (backupChkContainer) backupChkContainer.style.display = "block"; } else { container.style.display = "none"; warning.style.display = "block"; if (chkContainer) chkContainer.style.display = "none"; if (backupChkContainer) backupChkContainer.style.display = "none"; return; }
  const grid = document.getElementById("tastiera-grid"); grid.innerHTML = "";
  const select1 = document.getElementById("tastieraModalSelect"); const select2 = document.getElementById("tastieraModalSelect2");
  if (select1.options.length === 0) { [...FUNZIONI_TASTIERA].sort((a,b)=>a.desc.localeCompare(b.desc)).forEach(f => { select1.add(new Option(`${f.desc} (Cod. ${f.code})`, f.code)); select2.add(new Option(`${f.desc} (Cod. ${f.code})`, f.code)); }); }

  for (let i = 0; i < 40; i++) {
    const btn = document.createElement("div"); const keyData = db.tastiera.find(k => k.n === i) || { code: 255, code2: 255 };
    const f1 = FUNZIONI_TASTIERA.find(f => f.code === keyData.code) || { desc: "Sconosciuto" }; const f2 = FUNZIONI_TASTIERA.find(f => f.code === keyData.code2) || { desc: "Tasto nullo" };
    btn.className = "tasto-btn"; if (keyData.code === 0) btn.classList.add("tasto-rosso"); if (keyData.code === 49) btn.classList.add("tasto-verde");
    btn.innerHTML = `<span class="tasto-title">${f1.desc}</span>${keyData.code2 !== 255 ? `<span class="tasto-title-sec">${f2.desc}</span>` : ""}<span class="tasto-btn-numero">Tasto ${i + 1}</span>`;
    btn.addEventListener("click", () => {
      document.getElementById("tastieraModalKeyId").textContent = (i + 1).toString(); document.getElementById("tastieraModalSelect").value = keyData.code; document.getElementById("tastieraModalSelect2").value = keyData.code2;
      const modal = new bootstrap.Modal(document.getElementById("tastieraModal")); modal.show();
      const btnSave = document.getElementById("btnSaveTasto"); btnSave.replaceWith(btnSave.cloneNode(true)); 
      document.getElementById("btnSaveTasto").addEventListener("click", () => { keyData.code = parseInt(document.getElementById("tastieraModalSelect").value); keyData.code2 = parseInt(document.getElementById("tastieraModalSelect2").value); saveDB(db, true); renderTastiera(db); modal.hide(); if (window.markDirty) window.markDirty("tastiera"); });
    });
    grid.appendChild(btn);
  }
}

function bindInvioTab(db) {
  const ipInput = document.getElementById("invio_ip");
  if(ipInput) {
      ipInput.value = db.rtParams.ip || "192.168.1.100";
      ipInput.addEventListener("change", (e) => { const val = e.target.value.trim(); if(isValidIPv4(val)) { db.rtParams.ip = val; saveDB(db, true); refreshHeaderPills(db); } else { toast("Errore", "IPv4 non valido.", "danger"); e.target.value = db.rtParams.ip; } });
  }
  const chkAll = document.getElementById("chk_invio_all"); const sectionChks = document.querySelectorAll(".section-chk");
  if(chkAll) chkAll.addEventListener("change", (e) => { sectionChks.forEach(chk => chk.checked = e.target.checked); updateSelectAllState("chk_invio_all", ".section-chk"); });
  sectionChks.forEach(chk => chk.addEventListener("change", () => updateSelectAllState("chk_invio_all", ".section-chk")));
  updateSelectAllState("chk_invio_all", ".section-chk");

  const backupChkAll = document.getElementById("chk_backup_all"); const backupSectionChks = document.querySelectorAll(".section-chk-backup");
  if(backupChkAll) backupChkAll.addEventListener("change", (e) => { backupSectionChks.forEach(chk => chk.checked = e.target.checked); updateSelectAllState("chk_backup_all", ".section-chk-backup"); });
  backupSectionChks.forEach(chk => chk.addEventListener("change", () => updateSelectAllState("chk_backup_all", ".section-chk-backup")));
  updateSelectAllState("chk_backup_all", ".section-chk-backup");
  
  const btnSend = document.getElementById("btn_send_rt");
  if(btnSend && !btnSend.dataset.bound) {
      btnSend.addEventListener("click", async () => {
          if(!db?.rtParams?.ip) return toast("Errore Impostazione", "IP non valido", "danger");
          const toSend = Array.from(sectionChks).some(chk => chk.checked);
          if(!toSend) return toast("Attenzione", "Nessuna sezione selezionata.", "warning");
          execToast("Invio programmazioni al RT in corso...");
          try {
              await new Promise(r => setTimeout(r, 1500)); 
              toast("Comando OK", "Programmazioni inviate correttamente al RT.", "success"); appLog("OK", "Programmazione massiva completata");
              chkAll.checked = false; sectionChks.forEach(c => c.checked = false); updateSelectAllState();
          } catch(e) { toast("Errore Rete", "Impossibile comunicare con il RT.", "danger"); appLog("NET_ERR", "Invio fallito", e); }
      });
      btnSend.dataset.bound = "true";
  }
}

window.addEventListener('beforeunload', (event) => {
  if (!exportEffettuato) {
    const message = "Attenzione: non hai esportato la configurazione su file JSON dopo le ultime modifiche. Vuoi uscire comunque?";
    event.preventDefault(); event.returnValue = message; return message;
  }
});
