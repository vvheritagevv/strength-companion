(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const uid = () => crypto.randomUUID();
  const pad2 = n => String(n).padStart(2, "0");
  const localISO = d => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  const today = () => localISO(new Date());
  let currentWorkout = null;
  let toastTimer;

  function toast(message) {
    const el = $("toast");
    el.textContent = message;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), 4200);
  }
  function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  }
  function downloadJSON(filename, data) {
    const blob = new Blob([JSON.stringify(data, null, 2)], {type:"application/json"});
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }

  /* ---------- Backup settings (kept in localStorage so they are never exported or wiped by a restore) ---------- */
  const CFG_KEY = "sc-backup-config";
  const CFG_DEFAULTS = { autoDownload:false, cloudEnabled:false, cloudUrl:"", cloudAuth:"", pendingCloud:false, lastDownload:"", lastCloud:"", lastError:"", googleDriveEnabled:false, googleClientId:"", googleFolderId:"", pendingGoogleDrive:false, lastGoogleDrive:"", lastGoogleDriveError:"" };
  const GOOGLE_DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.file";
  const GOOGLE_FOLDER_NAME = "Strength Companion Backups";
  let googleTokenClient = null;
  let googleAccessToken = "";
  let googleTokenExpiresAt = 0;
  let googleDriveFolderId = "";
  let googleDriveFiles = [];
  function loadCfg() {
    try { return { ...CFG_DEFAULTS, ...JSON.parse(localStorage.getItem(CFG_KEY) || "{}") }; }
    catch { return { ...CFG_DEFAULTS }; }
  }
  function saveCfg(patch) {
    const cfg = { ...loadCfg(), ...patch };
    try { localStorage.setItem(CFG_KEY, JSON.stringify(cfg)); } catch (e) { console.warn("Could not save backup settings", e); }
    return cfg;
  }
  const backupName = () => `strength-companion-backup-${new Date().toISOString().replace(/[:.]/g,"-")}.json`;

  async function cloudPut(name, data) {
    const cfg = loadCfg();
    const base = cfg.cloudUrl.trim().replace(/\/+$/, "");
    if (!/^https:\/\//i.test(base)) throw new Error("Cloud URL must start with https://");
    const headers = { "Content-Type": "application/json" };
    if (cfg.cloudAuth.trim()) headers.Authorization = cfg.cloudAuth.trim();
    const res = await fetch(`${base}/${name}`, { method:"PUT", headers, body:JSON.stringify(data) });
    if (!res.ok) throw new Error(`Server replied ${res.status}`);
  }

  function getGoogleToken() {
    if (!googleAccessToken || Date.now() >= googleTokenExpiresAt - 60000) {
      throw new Error("Google Drive authorization has expired. Reconnect Google Drive to continue.");
    }
    return googleAccessToken;
  }

  async function driveRequest(path, options = {}) {
    const headers = { Authorization:`Bearer ${getGoogleToken()}`, ...(options.headers || {}) };
    const url = path.startsWith("https://") ? path : `https://www.googleapis.com/drive/v3/${path}`;
    const response = await fetch(url, { ...options, headers });
    if (!response.ok) {
      let detail = "";
      try { detail = (await response.json()).error?.message || ""; } catch {}
      if (response.status === 401) throw new Error("Google Drive authorization expired. Reconnect Google Drive.");
      throw new Error(`Google Drive replied ${response.status}${detail ? `: ${detail}` : ""}`);
    }
    if (response.status === 204) return null;
    const type = response.headers.get("content-type") || "";
    return type.includes("application/json") ? response.json() : response.text();
  }

  async function findOrCreateGoogleFolder() {
    const cfg = loadCfg();
    if (googleDriveFolderId || cfg.googleFolderId) {
      const id = googleDriveFolderId || cfg.googleFolderId;
      try {
        /* A trashed folder still returns 200, so check the flag; otherwise backups would go into the trash. */
        const folder = await driveRequest(`files/${encodeURIComponent(id)}?fields=id,name,mimeType,trashed`);
        if (!folder?.trashed) {
          googleDriveFolderId = id;
          return id;
        }
      } catch (err) {
        if (!String(err.message).includes("404")) throw err;
      }
      googleDriveFolderId = "";
      saveCfg({ googleFolderId:"" });
    }
    const q = `'root' in parents and name = '${GOOGLE_FOLDER_NAME}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;
    const params = new URLSearchParams({ q, spaces:"drive", pageSize:"100", fields:"files(id,name,mimeType)" });
    const found = await driveRequest(`files?${params}`);
    let folder = found.files?.[0];
    if (!folder) {
      folder = await driveRequest("files?fields=id,name,mimeType", {
        method:"POST", headers:{"Content-Type":"application/json"},
        body:JSON.stringify({ name:GOOGLE_FOLDER_NAME, mimeType:"application/vnd.google-apps.folder" })
      });
    }
    googleDriveFolderId = folder.id;
    saveCfg({ googleFolderId:folder.id });
    return folder.id;
  }

  async function listGoogleDriveBackups() {
    const folderId = await findOrCreateGoogleFolder();
    const q = `'${folderId}' in parents and trashed = false`;
    const params = new URLSearchParams({ q, spaces:"drive", pageSize:"100", orderBy:"createdTime desc", fields:"files(id,name,createdTime,mimeType,size)" });
    const result = await driveRequest(`files?${params}`);
    googleDriveFiles = (result.files || []).filter(f => f.name.startsWith("strength-companion-backup-") && f.name.endsWith(".json"));
    const select = $("google-drive-restore-select");
    if (select) {
      select.innerHTML = googleDriveFiles.length
        ? googleDriveFiles.map(f => `<option value="${escapeHTML(f.id)}">${escapeHTML(f.name.replace("strength-companion-backup-", "").replace(/\.json$/, ""))}</option>`).join("")
        : `<option value="">No Drive backups found</option>`;
    }
    return googleDriveFiles;
  }

  async function uploadGoogleDriveBackup(data) {
    if (!navigator.onLine) throw new Error("Device is offline");
    const folderId = await findOrCreateGoogleFolder();
    const boundary = `sc_${crypto.randomUUID().replace(/-/g, "")}`;
    const metadata = { name:backupName(), mimeType:"application/json", parents:[folderId] };
    const body = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(data)}\r\n--${boundary}--`;
    await driveRequest("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,createdTime", {
      method:"POST", headers:{"Content-Type":`multipart/related; boundary=${boundary}`}, body
    });
    const files = await listGoogleDriveBackups();
    for (const old of files.slice(10)) {
      try { await driveRequest(`files/${encodeURIComponent(old.id)}`, { method:"DELETE" }); }
      catch (err) { console.warn("Could not prune old Google Drive backup", err); }
    }
    saveCfg({ pendingGoogleDrive:false, lastGoogleDrive:new Date().toISOString(), lastGoogleDriveError:"" });
  }

  function requestGoogleAccessToken() {
    return new Promise((resolve, reject) => {
      const clientId = loadCfg().googleClientId.trim();
      if (!clientId) { reject(new Error("Enter your Google OAuth client ID first.")); return; }
      if (!window.google?.accounts?.oauth2) { reject(new Error("Google authorization library has not loaded. Check your internet connection and reload.")); return; }
      googleTokenClient = window.google.accounts.oauth2.initTokenClient({
        client_id:clientId, scope:GOOGLE_DRIVE_SCOPE,
        callback:response => {
          if (response.error || !response.access_token) { reject(new Error(response.error_description || response.error || "Google authorization failed.")); return; }
          googleAccessToken = response.access_token;
          googleTokenExpiresAt = Date.now() + Number(response.expires_in || 3600) * 1000;
          resolve(response);
        },
        error_callback:error => reject(new Error(error?.type || "Google authorization popup failed."))
      });
      try { googleTokenClient.requestAccessToken(); } catch (err) { reject(err); }
    });
  }

  async function connectGoogleDrive() {
    const clientId = $("google-client-id").value.trim();
    if (!clientId) throw new Error("Paste your Google OAuth client ID first.");
    saveCfg({ googleClientId:clientId });
    await requestGoogleAccessToken();
    await findOrCreateGoogleFolder();
    await listGoogleDriveBackups();
    renderBackupStatus();
    if (loadCfg().pendingGoogleDrive) {
      await uploadGoogleDriveBackup(await StrengthDB.exportAll());
      toast("Google Drive connected and the queued backup was uploaded.");
    } else {
      toast(`Google Drive connected. Backups will go to My Drive/${GOOGLE_FOLDER_NAME}.`);
    }
    renderBackupStatus();
  }

  async function retryPendingGoogleDrive() {
    const cfg = loadCfg();
    if (!cfg.googleDriveEnabled || !cfg.pendingGoogleDrive || !navigator.onLine || !googleAccessToken) return;
    try {
      await uploadGoogleDriveBackup(await StrengthDB.exportAll());
      toast("Queued Google Drive backup uploaded.");
    } catch (err) { saveCfg({ lastGoogleDriveError:err.message }); }
    renderBackupStatus();
  }

  async function runBackups() {
    const cfg = loadCfg();
    const data = await StrengthDB.exportAll();
    const results = [];
    if (cfg.autoDownload) {
      try { downloadJSON(backupName(), data); saveCfg({ lastDownload:new Date().toISOString() }); results.push("file downloaded"); }
      catch (err) { console.error(err); results.push("download failed"); }
    }
    if (cfg.cloudEnabled && cfg.cloudUrl) {
      try {
        if (!navigator.onLine) throw new Error("Device is offline");
        await cloudPut(backupName(), data);
        saveCfg({ pendingCloud:false, lastCloud:new Date().toISOString(), lastError:"" });
        results.push("custom cloud upload done");
      } catch (err) {
        console.warn("Cloud backup failed", err);
        saveCfg({ pendingCloud:true, lastError:err.message });
        results.push("custom cloud upload queued for retry");
      }
    }
    if (cfg.googleDriveEnabled) {
      try {
        await uploadGoogleDriveBackup(data);
        results.push("Google Drive backup uploaded");
      } catch (err) {
        console.warn("Google Drive backup failed", err);
        saveCfg({ pendingGoogleDrive:true, lastGoogleDriveError:err.message });
        results.push("Google Drive backup waiting for connection");
      }
    }
    return results;
  }

  async function retryPendingCloud() {
    const cfg = loadCfg();
    if (!cfg.cloudEnabled || !cfg.cloudUrl || !cfg.pendingCloud || !navigator.onLine) return;
    try {
      await cloudPut(backupName(), await StrengthDB.exportAll());
      saveCfg({ pendingCloud:false, lastCloud:new Date().toISOString(), lastError:"" });
      toast("Queued cloud backup uploaded.");
    } catch (err) { saveCfg({ lastError:err.message }); }
    renderBackupStatus();
  }

  function renderBackupStatus() {
    const cfg = loadCfg();
    const fmt = iso => iso ? new Date(iso).toLocaleString() : "never";
    const el = $("backup-status");
    if (!el) return;
    const driveState = googleAccessToken && Date.now() < googleTokenExpiresAt - 60000 ? "Connected for this session" : "Not connected this session";
    el.innerHTML = `<p class="muted">Last file download: ${escapeHTML(fmt(cfg.lastDownload))}</p>`
      + `<p class="muted">Last custom cloud upload: ${escapeHTML(fmt(cfg.lastCloud))}</p>`
      + `<p class="muted">Google Drive: ${driveState}. Last upload: ${escapeHTML(fmt(cfg.lastGoogleDrive))}</p>`
      + (cfg.pendingCloud ? `<p class="warning-text">A custom cloud upload is waiting to retry${cfg.lastError ? " (" + escapeHTML(cfg.lastError) + ")" : ""}.</p>` : "")
      + (cfg.pendingGoogleDrive ? `<p class="warning-text">A Google Drive backup is waiting. ${escapeHTML(cfg.lastGoogleDriveError || "Reconnect Google Drive to upload it.")}</p>` : "");
  }
  function loadBackupForm() {
    const cfg = loadCfg();
    $("cfg-cloud-enabled").checked = cfg.cloudEnabled;
    $("cfg-cloud-url").value = cfg.cloudUrl;
    $("cfg-cloud-auth").value = cfg.cloudAuth;
    $("cfg-google-drive-enabled").checked = cfg.googleDriveEnabled;
    $("google-client-id").value = cfg.googleClientId;
    renderBackupStatus();
  }
  function readBackupForm() {
    return { cloudEnabled:$("cfg-cloud-enabled").checked,
             cloudUrl:$("cfg-cloud-url").value.trim(), cloudAuth:$("cfg-cloud-auth").value.trim(),
             googleDriveEnabled:$("cfg-google-drive-enabled").checked, googleClientId:$("google-client-id").value.trim() };
  }
  function closeMoreMenu() {
    $("more-menu").hidden = true;
    $("more-tab").setAttribute("aria-expanded", "false");
  }
  function toggleMoreMenu() {
    const open = $("more-menu").hidden;
    $("more-menu").hidden = !open;
    $("more-tab").setAttribute("aria-expanded", String(open));
  }
  function switchView(name) {
    document.body.classList.toggle("focused-session", name === "workout" && !!currentWorkout?.focusedSession);
    document.querySelectorAll(".tab[data-view]").forEach(b => b.classList.toggle("active", b.dataset.view === name));
    /* On phones the secondary views live in the More menu; its button shows which one is open. */
    const inMenu = $("more-menu").querySelector(`[data-view="${name}"]`);
    $("more-tab").classList.toggle("active", !!inMenu);
    $("more-label").textContent = inMenu ? inMenu.textContent : "More";
    closeMoreMenu();
    document.querySelectorAll(".view").forEach(v => v.classList.toggle("active", v.id === `view-${name}`));
    if (name === "workout" && currentWorkout?.focusedSession) renderFocusedSession();
    if (name === "program") renderProgramTab();
    if (name === "templates") renderTemplates();
    if (name === "progress") renderProgress();
    if (name === "plates") renderPlates();
    if (name === "settings") renderSettings();
    if (name === "exercises") renderExercises();
    if (name === "history") renderHistory();
    if (name === "calendar") renderCalendar();
    if (name === "backup") { renderBackups(); loadBackupForm(); }
  }


  /* ---------- StrongLifts 5x5 program ---------- */
  const LIFTS = {
    squat:    { name:"Barbell squat",  short:"Squat",    category:"Legs" },
    bench:    { name:"Bench press",    short:"Bench",    category:"Chest" },
    row:      { name:"Barbell row",    short:"Row",      category:"Back" },
    ohp:      { name:"Overhead press", short:"OHP",      category:"Shoulders" },
    deadlift: { name:"Deadlift",       short:"Deadlift", category:"Posterior chain" }
  };
  const SCHEDULE = { A:[["squat",5,5],["bench",5,5],["row",5,5]], B:[["squat",5,5],["ohp",5,5],["deadlift",1,5]] };
  let program = null;
  const DEFAULT_PLATE_COUNTS = { 55:0, 45:10, 35:4, 25:4, 15:0, 10:4, 5:4, 2.5:4, 1.25:0 };
  const fmt = n => String(+Number(n).toFixed(2));
  const roundTo = (x, step) => Math.round(x / step) * step;
  /* Per-exercise bar: a number (lb) on the exercise, or null meaning "use the default bar". */
  function exerciseBar(ex) {
    const n = ex?.barWeight;
    if (n === null || n === undefined || n === "" || !Number.isFinite(Number(n)) || Number(n) < 0 || Number(n) > 200) return null;
    return Number(n);
  }
  const parseBar = v => exerciseBar({ barWeight:v });
  const barFor = ex => exerciseBar(ex) ?? program?.barWeight ?? 45;

  function defaultProgram() {
    const lifts = {};
    for (const k of Object.keys(LIFTS)) lifts[k] = { weight: k === "deadlift" ? 95 : 45, inc: k === "deadlift" ? 10 : 5, fails: 0, exerciseId: "" };
    return { id:"stronglifts", kind:"builtin", progression:"weight-only", protected:true, name:"StrongLifts 5x5", next:"A", barWeight:45, rounding:2.5, warmups:true, autoRest:true,
             restWorking:180, restWarmup:60, failsToDeload:3, deloadPct:10, plateCounts:{ ...DEFAULT_PLATE_COUNTS }, lifts };
  }
  async function loadProgram() {
    const base = defaultProgram();
    const rec = await StrengthDB.get("programs", "stronglifts");
    if (!rec) { await StrengthDB.put("programs", base); return base; }
    const lifts = {};
    for (const k of Object.keys(LIFTS)) lifts[k] = { ...base.lifts[k], ...(rec.lifts?.[k] || {}) };
    const merged = { ...base, ...rec, lifts };
    const counts = { ...base.plateCounts, ...(rec.plateCounts || {}) };
    if (!rec.plateCounts && Array.isArray(rec.plates)) for (const p of Object.keys(counts)) if (!rec.plates.includes(Number(p))) counts[p] = 0;
    merged.plateCounts = counts; delete merged.plates;
    return merged;
  }
  function warmupsFor(work, bar, step) {
    if (!(work > bar)) return [];
    const sets = [{ w:bar, r:5 }];
    for (const [pct, r] of [[0.4,5],[0.6,3],[0.8,2]]) {
      const w = roundTo(work * pct, step);
      if (w > bar && w < work && !sets.some(s => s.w === w)) sets.push({ w, r });
    }
    return sets;
  }
  async function ensureLiftExercise(key) {
    const all = await StrengthDB.getAll("exercises");
    const lift = program.lifts[key], info = LIFTS[key];
    let ex = all.find(e => e.id === lift.exerciseId) || all.find(e => e.name.toLowerCase() === info.name.toLowerCase());
    if (!ex) {
      ex = { id:uid(), name:info.name, category:info.category, equipment:"Barbell", instructions:"", defaultSets:5, defaultReps:5 };
      await StrengthDB.put("exercises", ex);
    }
    lift.exerciseId = ex.id;
    return ex;
  }
  async function startProgramWorkout() {
    if (currentWorkout.exercises.length && !confirm("Replace the workout in progress?")) return;
    const type = program.next;
    const entries = [];
    for (const [key, sets, reps] of SCHEDULE[type]) {
      const ex = await ensureLiftExercise(key);
      const lift = program.lifts[key];
      const mk = (w, r) => newSet(w, r, false, r);
      const bar = barFor(ex);
      const warm = program.warmups ? warmupsFor(lift.weight, bar, program.rounding).map(x => mk(x.w, x.r)) : [];
      entries.push({ id:uid(), exerciseId:ex.id, name:ex.name, category:ex.category || "", equipment:ex.equipment || "",
        instructions:ex.instructions || "", barWeight:exerciseBar(ex), notes:"", defaultSets:sets, defaultReps:reps, liftKey:key,
        warmupSets:warm, workingSets:Array.from({ length:sets }, () => mk(lift.weight, reps)) });
    }
    await StrengthDB.put("programs", program);
    currentWorkout = { id:uid(), date:today(), name:`StrongLifts ${type}`, sessionRpe:"", notes:"", program:{ id:"stronglifts", type }, exercises:entries };
    $("workout-name").value = currentWorkout.name;
    $("workout-date").value = currentWorkout.date;
    $("workout-rpe").value = ""; $("workout-notes").value = "";
    renderWorkout();
    enterFocusedSession();
    toast(`Workout ${type} ready. Check each set when done.`);
  }
  function applyProgression(workout) {
    const notes = [];
    if (!workout.program || !program) return notes;
    for (const entry of workout.exercises) {
      const lift = entry.liftKey && program.lifts[entry.liftKey];
      if (!lift || !entry.workingSets.length || !entry.workingSets.some(s => s.completed)) continue;
      const lifted = Math.max(...entry.workingSets.map(s => Number(s.weight) || 0));
      if (!lifted) continue;
      const short = LIFTS[entry.liftKey].short;
      const ok = entry.workingSets.length >= entry.defaultSets && entry.workingSets.every(s => s.completed && Number(s.reps) >= entry.defaultReps);
      if (ok) { lift.weight = lifted + lift.inc; lift.fails = 0; notes.push(`${short} ${fmt(lift.weight)}`); }
      else {
        lift.fails = (lift.fails || 0) + 1;
        if (lift.fails >= program.failsToDeload) {
          lift.weight = Math.max(entry.barWeight ?? program.barWeight, roundTo(lifted * (1 - program.deloadPct / 100), program.rounding));
          lift.fails = 0; notes.push(`${short} deload to ${fmt(lift.weight)}`);
        } else { lift.weight = lifted; notes.push(`${short} repeat ${fmt(lift.weight)}`); }
      }
    }
    program.next = workout.program.type === "A" ? "B" : "A";
    return notes;
  }
  function scheduledForToday() {
    return weeklySchedule[String(new Date().getDay())] || null;
  }
  function renderProgramPanel() {
    const host = $("program-panel");
    if (!host || !program) return;
    const scheduled = scheduledForToday();
    if (scheduled?.rest) {
      host.innerHTML = `<p class="eyebrow">TODAY'S SCHEDULE</p><h3>Rest day</h3><p class="muted">No workout is scheduled for ${WEEKDAYS[new Date().getDay()]}.</p>`;
      return;
    }
    if (scheduled?.programId === "stronglifts") {
      const lifts = SCHEDULE[program.next].map(([k, s, r]) => `${LIFTS[k].short} ${fmt(program.lifts[k].weight)} (${s}×${r})`).join(" · ");
      host.innerHTML = `<p class="eyebrow">TODAY'S SCHEDULE</p><h3>StrongLifts 5×5 · Workout ${program.next}</h3><p class="muted">${escapeHTML(lifts)}</p><button class="button primary full" data-action="start-scheduled">Start today's workout</button><p class="hint">Your weekly schedule selected StrongLifts for ${WEEKDAYS[new Date().getDay()]}.</p>`;
      return;
    }
    if (scheduled?.programId) {
      const scheduledProgram = customPrograms.find(p => p.id === scheduled.programId);
      const dayIndex = scheduledProgram?.days.findIndex(d => d.id === scheduled.dayId) ?? -1;
      if (scheduledProgram && dayIndex >= 0) {
        const day = scheduledProgram.days[dayIndex];
        const summary = daySummary(day, false);
        host.innerHTML = `<p class="eyebrow">TODAY'S SCHEDULE</p><h3>${escapeHTML(scheduledProgram.name)} · ${escapeHTML(day.name)}</h3><p class="muted">${escapeHTML(summary)}</p><button class="button primary full" data-action="start-scheduled">Start today's workout</button><p class="hint">Your weekly schedule selected this workout for ${WEEKDAYS[new Date().getDay()]}.</p>`;
        return;
      }
    }
    const custom = customPrograms.find(p => p.id === activeProgramId);
    if (custom) { renderCustomPanel(host, custom); return; }
    const lifts = SCHEDULE[program.next].map(([k, s, r]) => `${LIFTS[k].short} ${fmt(program.lifts[k].weight)} (${s}×${r})`).join(" · ");
    host.innerHTML = `${programSwitcherHTML()}<p class="eyebrow">STRONGLIFTS 5×5</p><h3>Next: Workout ${program.next}</h3><p class="muted">${escapeHTML(lifts)}</p>
      <button class="button primary full" data-action="start-program">Start workout ${program.next}</button><p class="hint">No workout is assigned to today. Your active program is shown instead.</p>`;
  }
  async function startScheduledWorkout() {
    const scheduled = scheduledForToday();
    if (!scheduled) { toast("No program is assigned to today."); return; }
    if (scheduled.programId === "stronglifts") return startProgramWorkout();
    const rec = customPrograms.find(p => p.id === scheduled.programId);
    const dayIndex = rec?.days.findIndex(d => d.id === scheduled.dayId) ?? -1;
    if (dayIndex < 0) { toast("The scheduled program day no longer exists. Update your weekly schedule."); return; }
    return startCustomDay(dayIndex, rec.id);
  }
  async function saveWeeklySchedule(day, value) {
    const next = { ...weeklySchedule };
    if (!value || value === "none") delete next[String(day)];
    else if (value === "rest") next[String(day)] = { rest:true };
    else if (value === "stronglifts") next[String(day)] = { programId:"stronglifts" };
    else {
      const [programId, dayId] = value.split("|");
      const rec = customPrograms.find(p => p.id === programId);
      if (!rec || !rec.days.some(d => d.id === dayId)) return;
      next[String(day)] = { programId, dayId };
    }
    weeklySchedule = next;
    await StrengthDB.put("settings", { id:"weekly-schedule", days:weeklySchedule });
    renderProgramList(); renderProgramPanel();
    toast(`${WEEKDAYS[day]} schedule saved.`);
  }
  function renderProgram() {
    const p = program, host = $("program-form");
    const liftRows = Object.keys(LIFTS).map(k => `<div class="lift-row"><strong>${LIFTS[k].name}${p.lifts[k].fails ? ` <span class="muted">· ${p.lifts[k].fails} failed in a row</span>` : ""}</strong>
      <div><label for="pg-w-${k}">Weight (lb)</label><input id="pg-w-${k}" type="number" step="0.5" min="0" value="${p.lifts[k].weight}"></div>
      <div><label for="pg-i-${k}">Add on success</label><input id="pg-i-${k}" type="number" step="0.5" min="0" value="${p.lifts[k].inc}"></div></div>`).join("");
    host.innerHTML = `
      <button class="button secondary small-button" data-pg-nav="list">← All programs</button>
      <div class="panel"><h3>Schedule</h3>
        <p class="muted">A: Squat 5×5, Bench 5×5, Row 5×5<br>B: Squat 5×5, Overhead press 5×5, Deadlift 1×5<br>Workouts alternate A and B.</p>
        <label for="pg-next">Next workout</label>
        <select id="pg-next"><option value="A"${p.next === "A" ? " selected" : ""}>Workout A</option><option value="B"${p.next === "B" ? " selected" : ""}>Workout B</option></select></div>
      <div class="panel"><h3>Working weights</h3>${liftRows}
        <p class="hint">Finish every set with the target reps and the weight goes up by the amount shown next time. Miss reps and you repeat it; after enough failures in a row it deloads.</p></div>
      <div class="panel"><h3>Settings</h3>
        <div class="inline-fields">
          <div><label for="pg-bar">Default bar (lb)</label><input id="pg-bar" type="number" step="0.5" min="0" value="${p.barWeight}"></div>
          <div><label for="pg-round">Round to (lb)</label><input id="pg-round" type="number" step="0.5" min="0.5" value="${p.rounding}"></div>
          <div><label for="pg-fails">Failures before deload</label><input id="pg-fails" type="number" step="1" min="1" value="${p.failsToDeload}"></div>
          <div><label for="pg-deload">Deload (%)</label><input id="pg-deload" type="number" step="1" min="1" max="50" value="${p.deloadPct}"></div>
        </div>
        <label class="check-row"><input type="checkbox" id="pg-warmups"${p.warmups ? " checked" : ""}> Add warm-up sets automatically</label>
        <p class="hint">Rest timer settings are on the Settings page.</p>
        <button class="button primary full" data-action="save-program">Save program</button></div>`;
  }
  async function saveProgramForm() {
    const num = (id, min, fallback) => { const v = Number($(id).value); return Number.isFinite(v) && v >= min ? v : fallback; };
    program.next = $("pg-next").value === "B" ? "B" : "A";
    program.barWeight = num("pg-bar", 0, 45);
    program.rounding = num("pg-round", 0.5, 2.5);
    program.failsToDeload = Math.round(num("pg-fails", 1, 3));
    program.deloadPct = num("pg-deload", 1, 10);
    program.warmups = $("pg-warmups").checked;
    for (const k of Object.keys(LIFTS)) {
      program.lifts[k].weight = num(`pg-w-${k}`, 0, program.lifts[k].weight);
      program.lifts[k].inc = num(`pg-i-${k}`, 0, program.lifts[k].inc);
    }
    await StrengthDB.put("programs", program);
    renderProgramPanel();
    toast("Program saved.");
  }

  /* ---------- In-progress workout draft (autosaved to IndexedDB) ---------- */
  const DRAFT_ID = "draft-workout";
  let draftTimer = null, draftReady = false, completing = false;
  function scheduleDraft() {
    if (!draftReady || completing) return;
    clearTimeout(draftTimer);
    draftTimer = setTimeout(flushDraft, 400);
  }
  async function flushDraft() {
    clearTimeout(draftTimer); draftTimer = null;
    if (!draftReady || completing || !currentWorkout) return;
    try {
      if (!currentWorkout.exercises.length) { await StrengthDB.remove("settings", DRAFT_ID); return; }
      await StrengthDB.put("settings", { id:DRAFT_ID, savedAt:new Date().toISOString(), workout:{
        ...currentWorkout, name:$("workout-name").value, date:$("workout-date").value,
        sessionRpe:$("workout-rpe").value, notes:$("workout-notes").value } });
    } catch (err) { console.warn("Draft save failed", err); }
  }
  async function clearDraft() {
    clearTimeout(draftTimer); draftTimer = null;
    try { await StrengthDB.remove("settings", DRAFT_ID); } catch (err) { console.warn("Draft clear failed", err); }
  }
  async function restoreDraft() {
    try {
      const rec = await StrengthDB.get("settings", DRAFT_ID);
      const w = rec?.workout;
      const valid = w && Array.isArray(w.exercises) && w.exercises.length
        && w.exercises.every(e => Array.isArray(e.warmupSets) && Array.isArray(e.workingSets));
      if (valid) {
        currentWorkout = w;
        $("workout-name").value = w.name || "Strength workout";
        $("workout-date").value = w.date || today();
        $("workout-rpe").value = w.sessionRpe ?? "";
        $("workout-notes").value = w.notes || "";
        renderWorkout();
        if (w.focusedSession && w.exercises.length) enterFocusedSession();
        toast(`Restored your unfinished workout (saved ${new Date(rec.savedAt).toLocaleString()}).`);
      }
    } catch (err) { console.warn("Could not restore draft", err); }
    draftReady = true;
  }

  /* ---------- Progress charts ---------- */
  function buildSeries(workouts) {
    const out = {};
    for (const w of workouts) {
      for (const e of (w.exercises || [])) {
        const done = (e.workingSets || []).filter(s => s.completed && Number(s.weight) > 0 && Number(s.reps) > 0);
        if (!done.length) continue;
        const top = done.reduce((a, s) => (Number(s.weight) > Number(a.weight) || (Number(s.weight) === Number(a.weight) && Number(s.reps) > Number(a.reps))) ? s : a);
        const e1rm = Math.max(...done.map(s => Number(s.reps) === 1 ? Number(s.weight) : Number(s.weight) * (1 + Number(s.reps) / 30)));
        (out[e.exerciseId] = out[e.exerciseId] || { name:e.name, points:[] }).points.push({
          date:w.date, createdAt:w.createdAt || "", top:Number(top.weight), reps:Number(top.reps),
          e1rm:Math.round(e1rm * 10) / 10, sets:done.length, total:e.workingSets.length, note:e.notes || "" });
      }
    }
    for (const k of Object.keys(out)) out[k].points.sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt));
    return out;
  }
  const shortDate = d => new Date(d + "T00:00:00").toLocaleDateString(undefined, { month:"short", day:"numeric" });
  function chartSVG(points, key, label) {
    const W = 360, H = 220, L = 42, R = 14, T = 14, B = 28, n = points.length;
    const vals = points.map(p => p[key]);
    let min = Math.min(...vals), max = Math.max(...vals);
    if (min === max) { min -= 5; max += 5; }
    const pad = (max - min) * 0.1; min = Math.max(0, min - pad); max += pad;
    const x = i => n === 1 ? L + (W - L - R) / 2 : L + (W - L - R) * i / (n - 1);
    const y = v => T + (H - T - B) * (1 - (v - min) / (max - min));
    let grid = "";
    for (let i = 0; i < 4; i++) {
      const v = min + (max - min) * i / 3;
      grid += `<line x1="${L}" x2="${W - R}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}" stroke="var(--line)" stroke-width="1"/>`
            + `<text x="${L - 6}" y="${(y(v) + 4).toFixed(1)}" text-anchor="end" font-size="10" fill="var(--muted)">${fmt(Math.round(v * 10) / 10)}</text>`;
    }
    const line = n > 1 ? `<polyline fill="none" stroke="var(--accent)" stroke-width="2.5" stroke-linejoin="round" points="${points.map((p, i) => `${x(i).toFixed(1)},${y(p[key]).toFixed(1)}`).join(" ")}"/>` : "";
    const dots = points.map((p, i) => `<circle cx="${x(i).toFixed(1)}" cy="${y(p[key]).toFixed(1)}" r="4" fill="var(--accent)"><title>${escapeHTML(shortDate(p.date))}: ${fmt(p[key])} lb</title></circle>`).join("");
    const idx = n === 1 ? [0] : n === 2 ? [0, 1] : [0, Math.floor((n - 1) / 2), n - 1];
    const xl = idx.map((i, k) => `<text x="${x(i).toFixed(1)}" y="${H - 8}" text-anchor="${k === 0 && n > 1 ? "start" : k === idx.length - 1 && n > 1 ? "end" : "middle"}" font-size="10" fill="var(--muted)">${escapeHTML(shortDate(points[i].date))}</text>`).join("");
    return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${escapeHTML(label)} progress chart">${grid}${line}${dots}${xl}</svg>`;
  }
  async function renderProgress() {
    const series = buildSeries(await StrengthDB.getAll("workouts"));
    const ids = Object.keys(series).sort((a, b) => series[b].points.length - series[a].points.length);
    const sel = $("progress-exercise"), prev = sel.value, host = $("progress-chart");
    if (!ids.length) {
      sel.innerHTML = ""; host.className = "empty-state"; host.textContent = "Complete a workout with at least one checked set to see progress.";
      $("progress-stats").innerHTML = ""; $("progress-list").innerHTML = ""; return;
    }
    sel.innerHTML = ids.map(id => `<option value="${escapeHTML(id)}">${escapeHTML(series[id].name)} (${series[id].points.length})</option>`).join("");
    sel.value = ids.includes(prev) ? prev : ids[0];
    const key = $("progress-metric").value === "e1rm" ? "e1rm" : "top";
    const s = series[sel.value], pts = s.points, vals = pts.map(p => p[key]);
    host.className = "chart-wrap"; host.innerHTML = chartSVG(pts, key, s.name);
    const start = vals[0], latest = vals.at(-1), change = latest - start;
    const pct = start ? ` (${change >= 0 ? "+" : ""}${(change / start * 100).toFixed(1)}%)` : "";
    const box = (label, value) => `<div class="stat"><span class="muted">${label}</span><strong>${escapeHTML(value)}</strong></div>`;
    $("progress-stats").innerHTML = box("Start", `${fmt(start)} lb`) + box("Latest", `${fmt(latest)} lb`)
      + box("Change", `${change >= 0 ? "+" : ""}${fmt(change)} lb${pct}`) + box("Best", `${fmt(Math.max(...vals))} lb`);
    $("progress-list").innerHTML = pts.slice(-10).reverse().map(p =>
      `<p class="muted">${escapeHTML(p.date)} · <strong>${fmt(p.top)} lb × ${p.reps}</strong> · ${p.sets}/${p.total} sets${key === "e1rm" ? ` · est. 1RM ${fmt(p.e1rm)}` : ""}</p>${p.note ? `<p class="hint">${escapeHTML(p.note)}</p>` : ""}`).join("");
  }

  /* ---------- Plate calculator (lb) ---------- */
  const PLATE_OPTIONS = [55, 45, 35, 25, 15, 10, 5, 2.5, 1.25];
  const PLATE_COLORS = { 55:"#d97777", 45:"#6fa8dc", 35:"#f2d16b", 25:"#8cc5a3", 15:"#e8b8a4", 10:"#e8edf0", 5:"#d97777", 2.5:"#b9a7d9", 1.25:"#a8b6c0" };
  /* Bounded per-side search. For equal loaded weights, use fewer plates first,
     then prefer 45 lb plates; this makes 45 + 15 win over 35 + 25 for a 60 lb side. */
  function calcPlates(target, bar, limits) {
    const need = Math.round(((target - bar) / 2) * 4);
    if (need < 0) return { error:"below" };
    const unit = p => Math.round(p * 4);
    const total = PLATE_OPTIONS.reduce((sum, p) => sum + unit(p) * Math.max(0, Math.floor(Number(limits[p]) || 0)), 0);
    const cap = Math.min(need, total);
    const preference = [45, 55, 35, 25, 15, 10, 5, 2.5, 1.25];
    const better = (candidate, current) => {
      if (!current) return true;
      const a = PLATE_OPTIONS.reduce((n, p) => n + (candidate[p] || 0), 0);
      const b = PLATE_OPTIONS.reduce((n, p) => n + (current[p] || 0), 0);
      if (a !== b) return a < b;
      for (const p of preference) if ((candidate[p] || 0) !== (current[p] || 0)) return (candidate[p] || 0) > (current[p] || 0);
      return false;
    };
    const best = new Array(cap + 1);
    best[0] = Object.fromEntries(PLATE_OPTIONS.map(p => [p, 0]));
    for (const p of PLATE_OPTIONS) {
      const w = unit(p), count = Math.max(0, Math.floor(Number(limits[p]) || 0));
      for (let n = 0; n < count; n++) {
        for (let sum = cap; sum >= w; sum--) {
          const prior = best[sum - w];
          if (!prior) continue;
          const candidate = { ...prior, [p]:(prior[p] || 0) + 1 };
          if (better(candidate, best[sum])) best[sum] = candidate;
        }
      }
    }
    let loadedUnits = cap;
    while (loadedUnits > 0 && !best[loadedUnits]) loadedUnits--;
    const counts = best[loadedUnits] || {};
    const plates = [];
    for (const p of PLATE_OPTIONS) for (let i = 0; i < (counts[p] || 0); i++) plates.push(p);
    const loaded = bar + 2 * loadedUnits / 4;
    return { plates, loaded, shortBy:Math.round((target - loaded) * 100) / 100 };
  }
  const perSideLimits = () => Object.fromEntries(PLATE_OPTIONS.map(p => [p, Math.floor((Number(program.plateCounts[p]) || 0) / 2)]));
  let plateToken = 0, plateExercises = [];
  const selectedPlateBar = () => { const ex = plateExercises.find(e => e.id === $("plate-exercise").value); return ex ? barFor(ex) : program.barWeight; };
  function setPlateBar() { const b = selectedPlateBar(); $("plate-bar").value = b; $("plate-bar").dataset.auto = String(b); }
  async function renderPlates() {
    if (!program) return;
    const token = ++plateToken;
    const exercises = (await StrengthDB.getAll("exercises")).sort((a, b) => a.name.localeCompare(b.name));
    if (token !== plateToken) return;
    plateExercises = exercises;
    const sel = $("plate-exercise"), prev = sel.value;
    sel.innerHTML = `<option value="">Default bar (${fmt(program.barWeight)} lb)</option>`
      + exercises.map(e => `<option value="${escapeHTML(e.id)}">${escapeHTML(e.name)} (${fmt(barFor(e))} lb bar)</option>`).join("");
    sel.value = exercises.some(e => e.id === prev) ? prev : "";
    const bar = $("plate-bar");
    if (bar.value === "" || bar.value === bar.dataset.auto) setPlateBar();
    $("plate-quick").innerHTML = Object.keys(LIFTS).map(k => `<button class="button small-button" data-plate-weight="${program.lifts[k].weight}">${LIFTS[k].short} ${fmt(program.lifts[k].weight)}</button>`).join("");
    const lim = perSideLimits();
    const own = PLATE_OPTIONS.filter(p => lim[p] > 0).sort((a, b) => b - a).map(p => `${lim[p]}×${p}`).join(", ");
    $("plate-summary").textContent = own ? `Per side you have: ${own}.` : "No plate pairs set up yet.";
    updatePlateResult();
  }
  function updatePlateResult() {
    const host = $("plate-result");
    const target = Number($("plate-target").value), bar = Number($("plate-bar").value);
    if (!$("plate-target").value || !(target > 0)) { host.innerHTML = `<p class="muted">Enter a target weight.</p>`; return; }
    if (!(bar >= 0)) { host.innerHTML = `<p class="muted">Enter the bar weight.</p>`; return; }
    const r = calcPlates(target, bar, perSideLimits());
    if (r.error) { host.innerHTML = `<p class="warning-text">${fmt(target)} lb is lighter than the ${fmt(bar)} lb bar.</p>`; return; }
    const chips = r.plates.map(p => `<span class="plate" style="background:${PLATE_COLORS[p] || "#a8b6c0"};height:${(1.5 + Math.min(p, 45) / 45 * 3.5).toFixed(1)}rem">${p}</span>`).join("");
    const counts = {};
    r.plates.forEach(p => counts[p] = (counts[p] || 0) + 1);
    const text = r.plates.length ? Object.keys(counts).map(Number).sort((x, y) => y - x).map(p => `${counts[p]} × ${p}`).join(", ") : "No plates, just the bar";
    host.innerHTML = `<h3>${fmt(r.loaded)} lb</h3>
      <p class="muted">Per side, inside to out:</p>
      <div class="plate-row">${chips || `<span class="muted">Empty bar</span>`}</div>
      <p>${escapeHTML(text)} <span class="muted">per side</span></p>
      ${r.shortBy > 0 ? `<p class="warning-text">You can't load exactly ${fmt(target)} lb with your plates. The closest you can load without going over is ${fmt(r.loaded)} lb (${fmt(r.shortBy)} lb short).</p>` : ""}`;
  }

  /* ---------- Settings: plate inventory ---------- */
  function renderSettings() {
    if (!program) return;
    $("set-bar").value = program.barWeight;
    $("set-auto-rest").checked = !!program.autoRest;
    $("set-rest-work").value = program.restWorking;
    $("set-rest-warm").value = program.restWarmup;
    $("cfg-auto-download").checked = loadCfg().autoDownload;
    $("settings-plates").innerHTML = PLATE_OPTIONS.map(p => {
      const n = Math.max(0, Math.floor(Number(program.plateCounts[p]) || 0));
      return `<div class="plate-count-row"><span class="plate" style="background:${PLATE_COLORS[p] || "#a8b6c0"}">${p}</span>
        <input type="number" min="0" max="99" step="1" inputmode="numeric" data-plate-count="${p}" value="${n}" aria-label="Number of ${p} lb plates you own">
        <span class="muted" id="pcs-${p}">${Math.floor(n / 2)} per side${n % 2 ? " (1 spare)" : ""}</span></div>`;
    }).join("");
  }
  function readPlateCounts() {
    const counts = {};
    document.querySelectorAll("[data-plate-count]").forEach(i => { counts[i.dataset.plateCount] = Math.min(99, Math.max(0, Math.floor(Number(i.value) || 0))); });
    return counts;
  }
  async function openPlates(weight, exerciseId) {
    switchView("plates");
    await renderPlates();
    $("plate-exercise").value = [...$("plate-exercise").options].some(o => o.value === exerciseId) ? exerciseId : "";
    setPlateBar();
    if (weight !== undefined && weight !== null && weight !== "") $("plate-target").value = weight;
    updatePlateResult();
  }

  /* ---------- Custom workout templates (stored in the programs store, kind "template") ---------- */
  const isTemplate = r => r && r.kind === "template" && Array.isArray(r.exercises);
  async function loadTemplates() {
    return (await StrengthDB.getAll("programs")).filter(isTemplate).sort((a, b) => a.name.localeCompare(b.name));
  }
  /* Built-in templates are added once if missing. Save a workout over one (same name) to customize it; it can't be deleted. */
  const BUILTIN_TEMPLATES = [{
    id:"builtin-kettlebell-emom", kind:"template", builtin:true, name:"Kettlebell EMOM",
    description:"30 minutes, one set at the top of every minute. Per-arm moves: do both arms inside the minute.",
    emom:{ interval:60 },
    exercises:[
      { exerciseId:"lib-kettlebell-swing", name:"Kettlebell swing", sets:10, reps:10, weight:null, warmups:[] },
      { exerciseId:"lib-kettlebell-goblet-squat", name:"Kettlebell goblet squat", sets:8, reps:8, weight:null, warmups:[] },
      { exerciseId:"lib-kettlebell-suitcase-hold", name:"Kettlebell suitcase hold", sets:6, reps:20, weight:null, warmups:[], perArm:true },
      { exerciseId:"lib-kettlebell-row", name:"Kettlebell row", sets:6, reps:8, weight:null, warmups:[], perArm:true }
    ]
  }];
  async function ensureBuiltinTemplates() {
    const library = Array.isArray(window.STRENGTH_DEFAULT_LIBRARY) ? window.STRENGTH_DEFAULT_LIBRARY : [];
    const [programs, exercises] = await Promise.all([StrengthDB.getAll("programs"), StrengthDB.getAll("exercises")]);
    const ids = new Set(exercises.map(e => e.id)), names = new Set(exercises.map(e => e.name.toLowerCase()));
    const needed = new Map();
    for (const tpl of BUILTIN_TEMPLATES) {
      if (programs.some(p => p.id === tpl.id)) continue;
      for (const te of tpl.exercises) {
        const ex = library.find(e => e.id === te.exerciseId);
        if (ex && !ids.has(ex.id) && !names.has(ex.name.toLowerCase())) needed.set(ex.id, { ...ex });
      }
      const now = new Date().toISOString();
      await StrengthDB.put("programs", { ...structuredClone(tpl), createdAt:now, updatedAt:now });
    }
    if (needed.size) await StrengthDB.putAll("exercises", [...needed.values()]);
  }
  function templateExercisesFromWorkout(workout) {
    return workout.exercises.map(e => {
      const last = e.workingSets.at(-1)?.weight;
      return { exerciseId:e.exerciseId, name:e.name, sets:e.workingSets.length || e.defaultSets || 5, reps:e.defaultReps || 5,
               weight:(last === "" || last === undefined) ? null : Number(last),
               warmups:e.warmupSets.map(s => ({ weight:s.weight, reps:s.reps })), ...(e.perArm ? { perArm:true } : {}) };
    });
  }
  function latestEntries(workouts) {
    const map = {};
    const sorted = [...workouts].sort((a, b) => (b.date || "").localeCompare(a.date || "") || (b.createdAt || "").localeCompare(a.createdAt || ""));
    for (const w of sorted) for (const e of (w.exercises || [])) if (!map[e.exerciseId] && e.workingSets?.length) map[e.exerciseId] = e;
    return map;
  }
  /* Structure (sets x reps) comes from the template; weights come from the last time you did the exercise, else the template. */
  function entryFromTemplate(te, ex, prev) {
    const count = Math.max(1, Number(te.sets) || 5), target = Math.max(1, Number(te.reps) || 5);
    const prevWork = prev?.workingSets || [];
    const lastW = prevWork.length ? prevWork.at(-1).weight : (te.weight ?? "");
    const working = Array.from({ length:count }, (_, i) => newSet(prevWork[i]?.weight ?? lastW ?? "", target, false, target));
    const warmSrc = prev?.warmupSets?.length ? prev.warmupSets : (te.warmups || []);
    const warm = warmSrc.map(s => newSet(s.weight, s.reps ?? s.targetReps ?? 5, false, s.targetReps || s.reps || 5));
    return { id:uid(), exerciseId:ex.id, name:ex.name, category:ex.category || "", equipment:ex.equipment || "",
             instructions:ex.instructions || "", barWeight:exerciseBar(ex), notes:"", defaultSets:count, defaultReps:target,
             ...(te.perArm ? { perArm:true } : {}), warmupSets:warm, workingSets:working };
  }
  async function startTemplateWorkout(id) {
    const tpl = await StrengthDB.get("programs", id);
    if (!isTemplate(tpl)) { toast("Template not found."); return false; }
    if (currentWorkout.exercises.length && !confirm("Replace the workout in progress?")) return false;
    const [library, workouts] = await Promise.all([StrengthDB.getAll("exercises"), StrengthDB.getAll("workouts")]);
    const prev = latestEntries(workouts);
    const entries = [];
    let skipped = 0;
    for (const te of tpl.exercises) {
      const ex = library.find(e => e.id === te.exerciseId) || library.find(e => e.name.toLowerCase() === String(te.name).toLowerCase());
      if (!ex) { skipped++; continue; }
      entries.push(entryFromTemplate(te, ex, prev[ex.id]));
    }
    if (!entries.length) { toast("None of this template's exercises are in your library anymore."); return false; }
    completing = false;
    currentWorkout = { id:uid(), date:today(), name:tpl.name, sessionRpe:"", notes:"", templateId:tpl.id, exercises:entries,
      ...(tpl.emom ? { emom:{ interval:clampInt(tpl.emom.interval || 60, 10, 600) } } : {}) };
    $("workout-name").value = currentWorkout.name;
    $("workout-date").value = currentWorkout.date;
    $("workout-rpe").value = ""; $("workout-notes").value = "";
    renderWorkout();
    enterFocusedSession();
    toast(skipped ? `${tpl.name} loaded. ${skipped} missing exercise${skipped === 1 ? "" : "s"} skipped.` : `${tpl.name} loaded.`);
    return true;
  }
  function openSaveTemplateDialog() {
    if (!currentWorkout.exercises.length) { toast("Add at least one exercise first."); return; }
    const name = $("workout-name").value.trim();
    $("template-name").value = /^(strength workout|stronglifts [ab])$/i.test(name) ? "" : name;
    $("template-dialog").showModal();
  }
  async function saveTemplate() {
    const name = $("template-name").value.trim();
    if (!name) return;
    const existing = (await loadTemplates()).find(t => t.name.toLowerCase() === name.toLowerCase());
    if (existing && !confirm(`Replace the existing template "${existing.name}"?`)) return;
    const now = new Date().toISOString();
    await StrengthDB.put("programs", { id:existing?.id || `template-${uid()}`, kind:"template", name,
      ...(existing?.builtin ? { builtin:true, description:existing.description || "" } : {}),
      createdAt:existing?.createdAt || now, updatedAt:now, emom:currentWorkout.emom ? { interval:emomInterval() } : null,
      exercises:templateExercisesFromWorkout(currentWorkout) });
    $("template-dialog").close();
    await renderTemplates();
    toast(`Template "${name}" saved.`);
  }
  async function renderTemplates() {
    const list = await loadTemplates();
    const host = $("template-list");
    if (!host) return;
    host.className = list.length ? "stack" : "stack empty-state";
    host.innerHTML = list.length ? list.map(t => `
      <article class="exercise-card"><div class="card-top"><div><h3>${escapeHTML(t.name)}${t.emom ? ` <span class="badge">EMOM</span>` : ""}${t.builtin ? ` <span class="badge">Built-in</span>` : ""}</h3>
        <p class="muted">${t.exercises.length} exercise${t.exercises.length === 1 ? "" : "s"}</p></div></div>
        ${t.description ? `<p class="hint">${escapeHTML(t.description)}</p>` : ""}
        <p class="muted">${t.exercises.map(e => `${escapeHTML(e.name)} ${t.emom ? `${e.sets}${Number(t.emom.interval) === 60 ? " min" : `×${t.emom.interval}s`} × ${e.reps}` : `${e.sets}×${e.reps}`}${e.perArm ? "/arm" : ""}${e.weight ? " @ " + fmt(e.weight) : ""}`).join(" · ")}</p>
        <div class="set-tools">
          <button class="button primary small-button" data-template-action="start" data-id="${escapeHTML(t.id)}">Start</button>
          <button class="button small-button" data-template-action="rename" data-id="${escapeHTML(t.id)}">Rename</button>
          ${t.builtin ? "" : `<button class="button danger small-button" data-template-action="delete" data-id="${escapeHTML(t.id)}">Delete</button>`}
        </div></article>`).join("")
      : "No templates yet. Build a workout, then tap Save as template.";
  }
  async function openTemplatePicker(target = null) {
    templatePickerTarget = target;
    $("template-picker-title").textContent = target ? "Add template to this day" : "Start from template";
    const list = await loadTemplates();
    $("template-picker-list").innerHTML = list.length
      ? list.map(t => `<button class="button" data-start-template="${escapeHTML(t.id)}">${escapeHTML(t.name)} <span class="muted">(${t.exercises.length} exercises)</span></button>`).join("")
      : `<p class="hint">No templates yet. Build a workout, then tap Save as template.</p>`;
    $("template-picker-dialog").showModal();
  }

  /* ---------- Per-exercise notes ---------- */
  let lastNotes = {};
  function buildLastNotes(workouts) {
    const map = {};
    const sorted = [...workouts].sort((a, b) => (b.date || "").localeCompare(a.date || "") || (b.createdAt || "").localeCompare(a.createdAt || ""));
    for (const w of sorted) for (const e of (w.exercises || [])) {
      const text = String(e.notes || "").trim();
      if (text && !map[e.exerciseId]) map[e.exerciseId] = { date:w.date, text };
    }
    return map;
  }
  async function loadLastNotes() { lastNotes = buildLastNotes(await StrengthDB.getAll("workouts")); }

  /* ---------- Add-exercise picker: category + equipment filters, search ---------- */
  const CATEGORY_ORDER = ["chest", "back", "shoulders", "arms", "legs", "posterior chain", "core", "power", "full body", "neck & grip", "conditioning"];
  const EQUIPMENT_ORDER = ["barbell", "trap bar", "ez-bar", "dumbbell", "adjustable dumbbells", "kettlebell", "landmine", "machine", "cable", "bodyweight", "band", "medicine ball", "sled"];
  let pickerExercises = [], pickerCategory = "", pickerEquipment = "", pickerQuery = "";
  let libraryExercises = [], libraryCategory = "", libraryEquipment = "", libraryQuery = "";
  const categoryLabel = ex => (ex.category || "").trim() || "Other";
  const categoryKey = ex => categoryLabel(ex).toLowerCase();
  const equipmentLabel = ex => (ex.equipment || "").trim() || "Other";
  const equipmentKey = ex => equipmentLabel(ex).toLowerCase();
  /* One entry per distinct value, in a sensible fixed order ("Other" last). */
  function pickerFacet(exercises, labelOf, keyOf, order) {
    const map = new Map();
    for (const ex of exercises) {
      const key = keyOf(ex);
      const entry = map.get(key) || { key, label:labelOf(ex), count:0 };
      entry.count++; map.set(key, entry);
    }
    const rank = k => k === "other" ? 200 : (order.indexOf(k) === -1 ? 100 : order.indexOf(k));
    return [...map.values()].sort((a, b) => rank(a.key) - rank(b.key) || a.label.localeCompare(b.label));
  }
  function filterPickerExercises(exercises, { category = "", equipment = "", query = "" } = {}) {
    const q = query.trim().toLowerCase();
    return exercises.filter(ex => (!category || categoryKey(ex) === category)
      && (!equipment || equipmentKey(ex) === equipment)
      && (!q || ex.name.toLowerCase().includes(q) || (ex.equipment || "").toLowerCase().includes(q)))
      .sort((a, b) => a.name.localeCompare(b.name));
  }
  function renderPicker() {
    const all = { category:pickerCategory, equipment:pickerEquipment, query:pickerQuery };
    const cats = pickerFacet(pickerExercises, categoryLabel, categoryKey, CATEGORY_ORDER);
    const equips = pickerFacet(pickerExercises, equipmentLabel, equipmentKey, EQUIPMENT_ORDER);
    if (pickerCategory && !cats.some(c => c.key === pickerCategory)) pickerCategory = all.category = "";
    if (pickerEquipment && !equips.some(c => c.key === pickerEquipment)) pickerEquipment = all.equipment = "";
    /* Counts on each row reflect the other filters, so a chip never promises exercises that the other filters would hide. */
    const catCounts = new Map(pickerFacet(filterPickerExercises(pickerExercises, { ...all, category:"" }), categoryLabel, categoryKey, []).map(c => [c.key, c.count]));
    const eqCounts = new Map(pickerFacet(filterPickerExercises(pickerExercises, { ...all, equipment:"" }), equipmentLabel, equipmentKey, []).map(c => [c.key, c.count]));
    const chip = (attr, key, label, count, selected) => `<button type="button" class="chip" ${attr}="${escapeHTML(key)}" aria-pressed="${selected}">${escapeHTML(label)} <span class="muted">${count}</span></button>`;
    const row = (items, counts, attr, selectedKey) => chip(attr, "", "All", [...counts.values()].reduce((a, b) => a + b, 0), selectedKey === "")
      + items.filter(c => counts.get(c.key) || c.key === selectedKey).map(c => chip(attr, c.key, c.label, counts.get(c.key) || 0, c.key === selectedKey)).join("");
    $("picker-chips").innerHTML = row(cats, catCounts, "data-picker-cat", pickerCategory);
    $("picker-equipment").innerHTML = row(equips, eqCounts, "data-picker-eq", pickerEquipment);
    const list = filterPickerExercises(pickerExercises, all);
    $("picker-list").innerHTML = !pickerExercises.length
      ? `<p class="hint">No exercises in your library yet. Add one in the Exercises tab.</p>`
      : list.length
        ? list.map(ex => `<button class="button" data-pick-exercise="${escapeHTML(ex.id)}">${escapeHTML(ex.name)} <span class="muted">(${escapeHTML(categoryLabel(ex))}${ex.equipment ? " · " + escapeHTML(ex.equipment) : ""})</span></button>`).join("")
        : `<p class="hint">No exercises match. Try another category or equipment, or clear the search.</p>`;
  }

  /* ---------- Custom programs (double progression) ---------- */
  const isProgram = r => r && r.kind === "program" && Array.isArray(r.days);
  let customPrograms = [], activeProgramId = "stronglifts", programScreen = { mode:"list" }, programDraft = null, pickerTarget = null;
  const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  let weeklySchedule = {};
  const clampInt = (v, lo, hi) => Math.min(hi, Math.max(lo, Math.round(Number(v) || 0)));

  async function loadCustomPrograms() {
    customPrograms = (await StrengthDB.getAll("programs")).filter(p => isProgram(p) && p.id !== "stronglifts").sort((a, b) => a.name.localeCompare(b.name));
    const [rec, schedule] = await Promise.all([StrengthDB.get("settings", "active-program"), StrengthDB.get("settings", "weekly-schedule")]);
    activeProgramId = rec?.programId && customPrograms.some(p => p.id === rec.programId) ? rec.programId : "stronglifts";
    weeklySchedule = schedule?.days && typeof schedule.days === "object" ? { ...schedule.days } : {};
    let scheduleChanged = false;
    for (const [weekday, assignment] of Object.entries(weeklySchedule)) {
      if (assignment?.rest || assignment?.programId === "stronglifts") continue;
      const scheduledProgram = customPrograms.find(p => p.id === assignment?.programId);
      if (!scheduledProgram || !scheduledProgram.days.some(d => d.id === assignment.dayId)) {
        delete weeklySchedule[weekday]; scheduleChanged = true;
      }
    }
    if (scheduleChanged) await StrengthDB.put("settings", { id:"weekly-schedule", days:weeklySchedule });
  }
  async function setActiveProgram(id) {
    activeProgramId = id;
    await StrengthDB.put("settings", { id:"active-program", programId:id });
  }
  function newProgramDraft() {
    return { id:`program-${uid()}`, kind:"program", name:"My program", createdAt:new Date().toISOString(), next:0, restWorking:120, restWarmup:60,
             days:[{ id:uid(), name:"Day 1", exercises:[] }] };
  }
  /* Double progression: hit the top of the rep range on every set and the weight goes up; otherwise keep the weight and build reps. */
  /* Kettlebells jump in big fixed sizes, so kettlebell exercises and EMOM days don't add weight on their own.
     Older saved exercises without the setting follow their day: off on EMOM days, on otherwise. */
  const autoWeight = (pe, day) => pe.autoWeight ?? !day?.emom;
  function nextDoubleProgression(pe, sets, increaseWeight = true) {
    if (!sets.some(s => s.completed)) return null;
    const lifted = Math.max(0, ...sets.map(s => Number(s.weight) || 0));
    const base = lifted > 0 ? lifted : (Number(pe.weight) || 0);
    const allDone = sets.length >= pe.sets && sets.every(s => s.completed);
    const reps = sets.map(s => Number(s.reps) || 0);
    /* Weight stays where you set it; next time starts from the reps you just did. */
    if (!increaseWeight) return { status:"hold", weight:base, lastReps:reps };
    if (allDone && reps.every(r => r >= pe.repMax)) return { status:"increase", weight:base + (Number(pe.increment) || 0), lastReps:[] };
    if (allDone && reps.every(r => r >= pe.repMin)) return { status:"build", weight:base, lastReps:reps };
    return { status:"repeat", weight:base, lastReps:[] };
  }
  async function applyCustomProgression(workout) {
    const rec = await StrengthDB.get("programs", workout.program.customId);
    if (!isProgram(rec)) return [];
    const all = rec.days.flatMap(d => d.exercises.map(pe => ({ pe, day:d })));
    const notes = [];
    for (const entry of workout.exercises) {
      const { pe, day } = all.find(x => x.pe.uid === entry.progUid) || {};
      if (!pe) continue;
      const result = nextDoubleProgression(pe, entry.workingSets, autoWeight(pe, day));
      if (!result) continue;
      pe.weight = result.weight > 0 ? result.weight : pe.weight;
      pe.lastReps = result.lastReps;
      if (result.status === "increase") notes.push(`${pe.name} → ${fmt(pe.weight)}`);
    }
    const at = rec.days.findIndex(d => d.id === workout.program.dayId);
    rec.next = ((at === -1 ? Number(workout.program.dayIndex) || 0 : at) + 1) % rec.days.length;
    rec.updatedAt = new Date().toISOString();
    await StrengthDB.put("programs", rec);
    return notes;
  }
  function entryFromProgramExercise(pe, ex) {
    const weight = pe.weight ?? "";
    const bar = barFor(ex);
    const warm = pe.warmup && Number(pe.weight) > bar ? warmupsFor(Number(pe.weight), bar, program?.rounding || 2.5).map(x => newSet(x.w, x.r, false, x.r)) : [];
    const working = Array.from({ length:pe.sets }, (_, i) => newSet(weight, clampInt(pe.lastReps?.[i] || pe.repMin, 1, 200), false, pe.repMax));
    return { id:uid(), exerciseId:ex.id, name:ex.name, category:ex.category || "", equipment:ex.equipment || "", instructions:ex.instructions || "",
             barWeight:exerciseBar(ex), notes:"", defaultSets:pe.sets, defaultReps:pe.repMax, repRange:[pe.repMin, pe.repMax], progUid:pe.uid,
             warmupSets:warm, workingSets:working };
  }
  async function startCustomDay(dayIndex, programId = activeProgramId) {
    const rec = customPrograms.find(p => p.id === programId);
    const day = rec?.days[dayIndex];
    if (!day) { toast("No active program."); return false; }
    if (currentWorkout.exercises.length && !confirm("Replace the workout in progress?")) return false;
    const library = await StrengthDB.getAll("exercises");
    const entries = [];
    let skipped = 0;
    for (const pe of day.exercises) {
      const ex = library.find(e => e.id === pe.exerciseId) || library.find(e => e.name.toLowerCase() === String(pe.name).toLowerCase());
      if (!ex) { skipped++; continue; }
      entries.push(entryFromProgramExercise(pe, ex));
    }
    if (!entries.length) { toast("None of this day's exercises are in your library anymore."); return false; }
    completing = false;
    currentWorkout = { id:uid(), date:today(), name:`${rec.name}: ${day.name}`.slice(0, 80), sessionRpe:"", notes:"",
      program:{ id:"custom", customId:rec.id, day:day.name, dayId:day.id, dayIndex, rest:{ working:rec.restWorking, warmup:rec.restWarmup } }, exercises:entries,
      ...(day.emom ? { emom:{ interval:clampInt(day.emom.interval || 60, 10, 600) } } : {}) };
    $("workout-name").value = currentWorkout.name;
    $("workout-date").value = currentWorkout.date;
    $("workout-rpe").value = ""; $("workout-notes").value = "";
    renderWorkout();
    enterFocusedSession();
    toast(skipped ? `${day.name} ready. ${skipped} missing exercise${skipped === 1 ? "" : "s"} skipped.` : `${day.name} ready. Check each set when done.`);
    return true;
  }
  function daySummary(day, withWeight) {
    const iv = day.emom ? clampInt(day.emom.interval || 60, 10, 600) : 0;
    const list = day.exercises.map(pe => `${pe.name} ${day.emom ? (iv === 60 ? `${pe.sets} min` : `${pe.sets}×${iv}s`) + ` × ${pe.repMin}–${pe.repMax}` : `${pe.sets}×${pe.repMin}–${pe.repMax}`}${withWeight && pe.weight ? " @ " + fmt(pe.weight) : ""}`).join(" · ");
    return day.emom ? `EMOM (every ${iv === 60 ? "minute" : iv + "s"}) · ${list}` : list;
  }
  function programSwitcherHTML() {
    if (!customPrograms.length) return "";
    const options = [["stronglifts", "StrongLifts 5×5"], ...customPrograms.map(p => [p.id, p.name])]
      .map(([id, name]) => `<option value="${escapeHTML(id)}"${id === activeProgramId ? " selected" : ""}>${escapeHTML(name)}</option>`).join("");
    return `<label for="program-switch">Program</label><select id="program-switch" data-action="switch-program">${options}</select>`;
  }
  function renderCustomPanel(host, rec) {
    const idx = Math.min(Math.max(Number(rec.next) || 0, 0), rec.days.length - 1);
    const day = rec.days[idx];
    const summary = daySummary(day, true);
    const others = rec.days.map((d, i) => i === idx ? "" : `<button class="button small-button" data-action="start-day" data-day="${i}">${escapeHTML(d.name)}</button>`).join("");
    host.innerHTML = `${programSwitcherHTML()}<p class="eyebrow">${escapeHTML(rec.name.toUpperCase())}</p><h3>Next: ${escapeHTML(day.name)}</h3><p class="muted">${escapeHTML(summary)}</p>
      <button class="button primary full" data-action="start-day" data-day="${idx}">Start ${escapeHTML(day.name)}</button>
      ${others ? `<div class="set-tools"><span class="muted">Or start:</span>${others}</div>` : ""}`;
  }

  /* ----- Programs tab ----- */
  function renderProgramTab() {
    $("new-program").hidden = programScreen.mode !== "list";
    if (programScreen.mode === "stronglifts") renderProgram();
    else if (programScreen.mode === "edit" && programDraft) renderProgramEditor();
    else renderProgramList();
  }
  function renderProgramList() {
    const badge = id => id === activeProgramId ? ` <span class="badge">Active</span>` : "";
    const activate = id => id === activeProgramId ? "" : `<button class="button primary small-button" data-pg-activate="${escapeHTML(id)}">Make active</button>`;
    const sl = `<article class="exercise-card"><h3>StrongLifts 5×5${badge("stronglifts")} <span class="badge">Built-in · cannot delete</span></h3>
      <p class="muted">A: Squat, Bench, Row · B: Squat, Overhead press, Deadlift. Weight-only progression: add weight after successful workouts; repeat or deload weight after missed reps.</p>
      <div class="set-tools">${activate("stronglifts")}<button class="button small-button" data-pg-nav="stronglifts">Settings</button></div></article>`;
    const customs = customPrograms.map(p => `<article class="exercise-card"><h3>${escapeHTML(p.name)}${badge(p.id)}</h3>
      <p class="muted">${p.days.length} day${p.days.length === 1 ? "" : "s"}: ${escapeHTML(p.days.map(d => d.name).join(", "))}. Double progression.</p>
      <div class="set-tools">${activate(p.id)}<button class="button small-button" data-pg-edit="${escapeHTML(p.id)}">Edit</button>
        <button class="button small-button" data-pg-dup="${escapeHTML(p.id)}">Duplicate</button>
        <button class="button small-button danger" data-pg-delete="${escapeHTML(p.id)}">Delete</button></div></article>`).join("");
    const scheduleRows = WEEKDAYS.map((day, i) => {
      const current = weeklySchedule[String(i)];
      const currentValue = current?.rest ? "rest" : current?.programId === "stronglifts" ? "stronglifts" : current?.programId ? `${current.programId}|${current.dayId || ""}` : "none";
      const options = [`<option value="none"${currentValue === "none" ? " selected" : ""}>Use active program</option>`,
        `<option value="rest"${currentValue === "rest" ? " selected" : ""}>Rest day</option>`,
        `<option value="stronglifts"${currentValue === "stronglifts" ? " selected" : ""}>StrongLifts 5×5 (A/B rotation)</option>`];
      for (const p of customPrograms) for (const d of p.days) {
        const value = `${p.id}|${d.id}`;
        options.push(`<option value="${escapeHTML(value)}"${currentValue === value ? " selected" : ""}>${escapeHTML(p.name)} — ${escapeHTML(d.name)}</option>`);
      }
      return `<div class="schedule-row"><label for="schedule-${i}">${day}</label><select id="schedule-${i}" data-weekday-schedule="${i}">${options.join("")}</select></div>`;
    }).join("");
    $("program-form").innerHTML = `<div class="stack">${sl}${customs}</div>
      <div class="panel"><h3>Weekly schedule</h3><p class="hint">Assign a workout or rest day to each weekday. When you open Strength Companion, the Workout tab will offer today's scheduled workout. StrongLifts continues its A/B rotation; custom programs let you select a specific program day. “Use active program” keeps the normal fallback.</p>${scheduleRows}</div>
      <p class="hint">The active program remains your fallback on days without a scheduled workout. StrongLifts is built in and cannot be deleted.</p>`;
  }
  const peFieldHTML = (label, field, value, attrs = "") => `<div><label>${label}</label><input type="number" data-pe-field="${field}" value="${value ?? ""}" ${attrs}></div>`;
  function renderProgramEditor() {
    const d = programDraft;
    const days = d.days.map((day, di) => `<div class="panel day-card" data-day="${di}">
      <div class="card-top"><input class="day-name" data-pe="day-name" value="${escapeHTML(day.name)}" maxlength="40" aria-label="Day name">
        <button class="button small-button danger" data-pe-action="remove-day"${d.days.length < 2 ? " disabled" : ""}>Remove day</button></div>
      <label class="check-row"><input type="checkbox" data-pe="day-emom"${day.emom ? " checked" : ""}> EMOM day: one set every interval, exercises back to back</label>
      ${day.emom ? `<div class="inline-fields"><div><label>Interval (seconds)</label><input type="number" data-pe="day-emom-interval" min="10" max="600" step="5" value="${escapeHTML(day.emom.interval)}"></div></div>` : ""}
      ${day.exercises.length ? day.exercises.map((ex, ei) => `<div class="pe-ex" data-ex="${ei}">
        <div class="card-top"><strong>${escapeHTML(ex.name)}</strong><div class="set-tools">
          <button class="button small-button" data-pe-action="ex-up" aria-label="Move up">↑</button><button class="button small-button" data-pe-action="ex-down" aria-label="Move down">↓</button>
          <button class="button small-button danger" data-pe-action="remove-ex">Remove</button></div></div>
        <div class="inline-fields">
          ${day.emom ? peFieldHTML(Number(day.emom.interval) === 60 ? "Minutes" : "Intervals", "sets", ex.sets, 'min="1" max="60" step="1"') : peFieldHTML("Sets", "sets", ex.sets, 'min="1" max="20" step="1"')}
          ${peFieldHTML("Weight (lb)", "weight", ex.weight, 'min="0" step="0.5" placeholder="Set it first workout"')}
          ${peFieldHTML("Min reps", "repMin", ex.repMin, 'min="1" max="100" step="1"')}
          ${peFieldHTML("Max reps", "repMax", ex.repMax, 'min="1" max="100" step="1"')}
          ${autoWeight(ex, day) ? peFieldHTML("Add on success (lb)", "increment", ex.increment, 'min="0" step="0.5"') : ""}
        </div>
        <label class="check-row"><input type="checkbox" data-pe-field="autoWeight"${autoWeight(ex, day) ? " checked" : ""}> Increase the weight automatically</label>
        <label class="check-row"><input type="checkbox" data-pe-field="warmup"${ex.warmup ? " checked" : ""}> Add warm-up sets</label></div>`).join("") : `<p class="muted">No exercises yet.</p>`}
      <div class="set-tools"><button class="button secondary" data-pe-action="add-exercise">Add exercise</button>
        <button class="button secondary" data-pe-action="add-template">Add from template</button></div></div>`).join("");
    $("program-form").innerHTML = `
      <button class="button secondary small-button" data-pe-action="cancel">← All programs</button>
      <div class="panel"><label for="pe-name">Program name</label><input id="pe-name" value="${escapeHTML(d.name)}" maxlength="60">
        <div class="inline-fields"><div><label for="pe-rest-work">Rest after working set (s)</label><input id="pe-rest-work" type="number" min="10" step="5" value="${d.restWorking}"></div>
        <div><label for="pe-rest-warm">Rest after warm-up (s)</label><input id="pe-rest-warm" type="number" min="10" step="5" value="${d.restWarmup}"></div></div>
        <p class="hint">Double progression: you work within a rep range. Reach the max reps on every set and the weight goes up by "Add on success" next time. Until then you keep the weight and try to beat your reps. Untick "Increase the weight automatically" (the default for kettlebells and EMOM days) to keep the weight until you change it yourself. Days run in order and repeat.</p></div>
      ${days}
      <button class="button secondary full" data-pe-action="add-day">Add day</button>
      <button class="button primary full" data-pe-action="save">Save program</button>`;
  }
  function validateProgramDraft(d) {
    if (!d.name.trim()) return "Give the program a name.";
    for (const day of d.days) {
      if (!day.name.trim()) return "Give every day a name.";
      if (!day.exercises.length) return `${day.name} needs at least one exercise.`;
      if (day.emom && !(Number(day.emom.interval) >= 10 && Number(day.emom.interval) <= 600)) return `${day.name}: EMOM interval must be 10 to 600 seconds.`;
      const maxSets = day.emom ? 60 : 20;
      for (const ex of day.exercises) {
        const sets = Number(ex.sets), min = Number(ex.repMin), max = Number(ex.repMax), inc = Number(ex.increment);
        if (!(sets >= 1 && sets <= maxSets)) return `${ex.name}: ${day.emom ? "intervals" : "sets"} must be 1 to ${maxSets}.`;
        if (!(min >= 1 && max >= min && max <= 100)) return `${ex.name}: max reps must be at least min reps.`;
        if (ex.weight !== null && !(Number(ex.weight) >= 0)) return `${ex.name}: weight can't be negative.`;
        if (!(inc >= 0 && inc <= 100)) return `${ex.name}: "Add on success" must be 0 to 100.`;
      }
    }
    if (!(Number(d.restWorking) >= 10 && Number(d.restWarmup) >= 10)) return "Rest times must be at least 10 seconds.";
    return null;
  }
  function normalizeProgramDraft(d) {
    return { ...d, name:d.name.trim().slice(0, 60), updatedAt:new Date().toISOString(),
      restWorking:clampInt(d.restWorking, 10, 900), restWarmup:clampInt(d.restWarmup, 10, 900),
      next:Math.min(Math.max(Number(d.next) || 0, 0), d.days.length - 1),
      days:d.days.map(day => ({ ...day, name:day.name.trim().slice(0, 40), emom:day.emom ? { interval:clampInt(day.emom.interval, 10, 600) } : null, exercises:day.exercises.map(ex => ({ ...ex,
        sets:clampInt(ex.sets, 1, day.emom ? 60 : 20), repMin:clampInt(ex.repMin, 1, 100), repMax:clampInt(ex.repMax, 1, 100),
        weight:ex.weight === null || ex.weight === "" ? null : Number(ex.weight), increment:Number(ex.increment) || 0, lastReps:ex.lastReps || [] })) })) };
  }
  let templatePickerTarget = null;
  function newProgramExercise(ex, { sets, repMax, weight, warmup }) {
    const max = clampInt(repMax || 10, 1, 100);
    return { uid:uid(), exerciseId:ex.id, name:ex.name, sets:clampInt(sets || 3, 1, 20), repMin:Math.max(1, Math.round(max * 0.7)), repMax:max,
             weight:weight > 0 ? weight : null, increment:5, autoWeight:!/kettlebell/i.test(ex.equipment || ""), warmup:warmup ?? /barbell|ez/i.test(ex.equipment || ""), lastReps:[] };
  }
  /* Weight comes from the last time you did the exercise, else the template's weight. */
  function programExerciseFromTemplate(te, ex, prev) {
    const prevW = prev?.workingSets?.length ? Number(prev.workingSets.at(-1).weight) : NaN;
    return newProgramExercise(ex, { sets:te.sets || ex.defaultSets, repMax:te.reps || ex.defaultReps,
      weight:prevW > 0 ? prevW : Number(te.weight), warmup:(te.warmups?.length > 0) || /barbell|ez/i.test(ex.equipment || "") });
  }
  async function addTemplateToProgramDay(templateId, dayIndex) {
    const tpl = await StrengthDB.get("programs", templateId);
    const day = programDraft?.days[dayIndex];
    if (!isTemplate(tpl) || !day) { toast("Could not add that template."); return; }
    const [library, workouts] = await Promise.all([StrengthDB.getAll("exercises"), StrengthDB.getAll("workouts")]);
    const last = latestEntries(workouts);
    let added = 0, skipped = 0;
    for (const te of tpl.exercises) {
      const ex = library.find(e => e.id === te.exerciseId) || library.find(e => e.name.toLowerCase() === String(te.name).toLowerCase());
      if (!ex) { skipped++; continue; }
      day.exercises.push(programExerciseFromTemplate(te, ex, last[ex.id]));
      added++;
    }
    renderProgramEditor();
    toast(added ? `Added ${added} exercise${added === 1 ? "" : "s"} from ${tpl.name}${skipped ? `. ${skipped} missing from your library skipped` : ""}.` : "None of that template's exercises are in your library anymore.");
  }
  async function addExerciseToProgramDraft(ex) {
    const target = pickerTarget;
    pickerTarget = null;
    $("picker-dialog").close();
    const day = programDraft?.days[target?.dayIndex];
    if (!day) return;
    const last = latestEntries(await StrengthDB.getAll("workouts"))[ex.id];
    const lastW = last?.workingSets?.length ? Number(last.workingSets.at(-1).weight) : NaN;
    const repMax = clampInt(ex.defaultReps || 10, 1, 100);
    day.exercises.push(newProgramExercise(ex, { sets:ex.defaultSets, repMax, weight:lastW }));
    renderProgramEditor();
  }
  function handleProgramEditorInput(t) {
    const d = programDraft;
    if (programScreen.mode !== "edit" || !d) return;
    if (t.id === "pe-name") d.name = t.value;
    else if (t.id === "pe-rest-work") d.restWorking = Number(t.value);
    else if (t.id === "pe-rest-warm") d.restWarmup = Number(t.value);
    else if (t.dataset.pe === "day-name") d.days[t.closest(".day-card").dataset.day].name = t.value;
    else if (t.dataset.pe === "day-emom") {
      const day = d.days[t.closest(".day-card").dataset.day];
      if (!!day.emom !== t.checked) {
        day.emom = t.checked ? { interval:60 } : null;
        if (t.checked) day.exercises.forEach(x => { x.autoWeight = false; });
        renderProgramEditor();
      }
    }
    else if (t.dataset.pe === "day-emom-interval") {
      const day = d.days[t.closest(".day-card").dataset.day];
      if (day.emom) day.emom.interval = Number(t.value);
    }
    else if (t.dataset.peField) {
      const ex = d.days[t.closest(".day-card").dataset.day].exercises[t.closest(".pe-ex").dataset.ex];
      const f = t.dataset.peField;
      if (ex && f === "autoWeight") { if (autoWeight(ex, d.days[t.closest(".day-card").dataset.day]) !== t.checked) { ex.autoWeight = t.checked; renderProgramEditor(); } }
      else if (ex) ex[f] = f === "warmup" ? t.checked : f === "weight" ? (t.value === "" ? null : Number(t.value)) : Number(t.value);
    }
  }
  async function handleProgramClick(e) {
    const nav = e.target.closest("[data-pg-nav]"), act = e.target.closest("[data-pg-activate]"), edit = e.target.closest("[data-pg-edit]"),
          dup = e.target.closest("[data-pg-dup]"), del = e.target.closest("[data-pg-delete]"), pe = e.target.closest("[data-pe-action]");
    if (nav) { programScreen = { mode:nav.dataset.pgNav }; programDraft = null; renderProgramTab(); return; }
    if (act) { await setActiveProgram(act.dataset.pgActivate); renderProgramTab(); renderProgramPanel(); toast("Active program changed."); return; }
    if (edit) { const rec = customPrograms.find(p => p.id === edit.dataset.pgEdit); if (rec) { programDraft = structuredClone(rec); programScreen = { mode:"edit" }; renderProgramTab(); } return; }
    if (dup) {
      const rec = customPrograms.find(p => p.id === dup.dataset.pgDup); if (!rec) return;
      const copy = structuredClone(rec);
      copy.id = `program-${uid()}`; copy.name = `${rec.name} copy`.slice(0, 60); copy.createdAt = new Date().toISOString();
      copy.days.forEach(day => { day.id = uid(); day.exercises.forEach(x => { x.uid = uid(); }); });
      await StrengthDB.put("programs", copy); await loadCustomPrograms(); renderProgramTab(); toast("Program duplicated."); return;
    }
    if (del) {
      if (del.dataset.pgDelete === "stronglifts") { toast("StrongLifts is built in and cannot be deleted."); return; }
      const rec = customPrograms.find(p => p.id === del.dataset.pgDelete); if (!rec) return;
      if (!confirm(`Delete "${rec.name}"? Past workouts are not affected.`)) return;
      await StrengthDB.remove("programs", rec.id);
      for (const [weekday, assignment] of Object.entries(weeklySchedule)) if (assignment.programId === rec.id) delete weeklySchedule[weekday];
      await StrengthDB.put("settings", { id:"weekly-schedule", days:weeklySchedule });
      if (activeProgramId === rec.id) await setActiveProgram("stronglifts");
      await loadCustomPrograms(); renderProgramTab(); renderProgramPanel(); toast("Program deleted."); return;
    }
    if (!pe || !programDraft) return;
    const d = programDraft, action = pe.dataset.peAction;
    const dayEl = pe.closest(".day-card"), exEl = pe.closest(".pe-ex");
    const di = dayEl ? Number(dayEl.dataset.day) : -1, ei = exEl ? Number(exEl.dataset.ex) : -1;
    if (action === "cancel") { programScreen = { mode:"list" }; programDraft = null; renderProgramTab(); return; }
    if (action === "add-day") { d.days.push({ id:uid(), name:`Day ${d.days.length + 1}`, exercises:[] }); renderProgramEditor(); return; }
    if (action === "remove-day" && d.days.length > 1) {
      if (d.days[di].exercises.length && !confirm(`Remove ${d.days[di].name} and its exercises?`)) return;
      d.days.splice(di, 1); renderProgramEditor(); return;
    }
    if (action === "add-exercise") { await openPicker({ dayIndex:di }); return; }
    if (action === "add-template") { await openTemplatePicker({ dayIndex:di }); return; }
    if (action === "remove-ex") { d.days[di].exercises.splice(ei, 1); renderProgramEditor(); return; }
    if (action === "ex-up" || action === "ex-down") {
      const list = d.days[di].exercises, to = action === "ex-up" ? ei - 1 : ei + 1;
      if (to >= 0 && to < list.length) { [list[ei], list[to]] = [list[to], list[ei]]; renderProgramEditor(); }
      return;
    }
    if (action === "save") {
      const problem = validateProgramDraft(d);
      if (problem) { toast(problem); return; }
      const isNew = !customPrograms.some(p => p.id === d.id);
      await StrengthDB.put("programs", normalizeProgramDraft(d));
      await loadCustomPrograms();
      programScreen = { mode:"list" }; programDraft = null;
      if (isNew && confirm(`Saved. Make "${d.name.trim()}" your active program?`)) await setActiveProgram(d.id);
      renderProgramTab(); renderProgramPanel(); toast("Program saved.");
    }
  }
  async function openPicker(target) {
    pickerTarget = target;
    pickerExercises = await StrengthDB.getAll("exercises");
    pickerCategory = ""; pickerEquipment = ""; pickerQuery = ""; $("picker-search").value = "";
    renderPicker();
    $("picker-dialog").showModal();
    $("picker-list").scrollTop = 0;
  }

  /* ---------- Rest timer ---------- */
  let timerEnd = 0, timerInt = null, audioCtx = null;
  /* Must run inside a tap/click so mobile browsers allow sound. */
  function ensureAudio() {
    try { audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)(); audioCtx.resume?.(); } catch { /* optional */ }
    return audioCtx;
  }
  /* Plays one tone at an audio-clock time (seconds); returns the oscillator so a scheduled tone can be cancelled. */
  function tone(freq, duration, when, volume = 0.22) {
    try {
      if (!audioCtx) return null;
      const t = Math.max(audioCtx.currentTime, when ?? audioCtx.currentTime);
      const o = audioCtx.createOscillator(), g = audioCtx.createGain();
      o.type = "square"; o.frequency.value = freq;
      g.gain.setValueAtTime(volume, t);
      g.gain.setValueAtTime(volume, t + duration - 0.02);
      g.gain.linearRampToValueAtTime(0, t + duration);
      o.connect(g); g.connect(audioCtx.destination);
      o.start(t); o.stop(t + duration);
      return o;
    } catch { return null; /* audio is optional */ }
  }
  function beep() { tone(880, 0.5); }
  function startRest(seconds) {
    if (!seconds) return;
    ensureAudio();
    timerEnd = Date.now() + seconds * 1000;
    $("rest-timer").hidden = false;
    clearInterval(timerInt);
    timerInt = setInterval(tickRest, 250);
    tickRest();
  }
  function stopRest() { clearInterval(timerInt); timerInt = null; $("rest-timer").hidden = true; }
  function tickRest() {
    if (!timerInt) return;
    const left = Math.ceil((timerEnd - Date.now()) / 1000);
    if (left <= 0) {
      stopRest();
      navigator.vibrate?.([300, 150, 300]);
      beep();
      toast("Rest over. Next set!");
      return;
    }
    $("rest-time").textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
  }
  function adjustRest(delta) { if (timerInt) { timerEnd += delta * 1000; tickRest(); } }

  /* ---------- EMOM timer ----------
     Each working set is one interval. A slot is { entryId, setId, leadIn? }; when an interval ends its set is
     checked and the timer moves to the next unchecked working set, then on to the next exercise. Beeps are
     scheduled ahead on the audio clock so they stay on time even when timer ticks arrive late. */
  const EMOM_LEAD_IN = 10;
  const emom = { state:"idle", workoutId:null, slot:null, endsAt:0, remaining:0, interval:null, scheduled:new Map(), wakeLock:null };
  const emomInterval = () => clampInt(currentWorkout?.emom?.interval || 60, 10, 600);
  const emomUnit = () => emomInterval() === 60 ? "Minute" : "Interval";
  const clock = ms => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${pad2(s % 60)}`; };
  function emomResolve(slot) {
    if (!slot || !currentWorkout) return null;
    const e = currentWorkout.exercises.findIndex(x => x.id === slot.entryId);
    if (e < 0) return null;
    return { e, s:currentWorkout.exercises[e].workingSets.findIndex(x => x.id === slot.setId) };
  }
  /* First unchecked working set at or after exercise e, set s. */
  function emomFindFrom(e, s = 0) {
    const list = currentWorkout?.exercises || [];
    for (; e < list.length; e++, s = 0) {
      const sets = list[e].workingSets;
      for (let i = Math.max(0, s); i < sets.length; i++) if (!sets[i].completed) return { entryId:list[e].id, setId:sets[i].id };
    }
    return null;
  }
  function emomAfter(slot) {
    const at = emomResolve(slot);
    if (!at) return emomFindFrom(Number(currentWorkout?.activeExerciseIndex) || 0);
    return emomFindFrom(at.e, at.s < 0 ? 0 : at.s + 1);
  }
  function emomSlotInfo(slot) {
    const at = emomResolve(slot);
    if (!at || at.s < 0) return null;
    const entry = currentWorkout.exercises[at.e];
    return { ...at, entry, set:entry.workingSets[at.s] };
  }
  function playCue(kind, when) {
    const at = when ?? audioCtx?.currentTime ?? 0;
    if (kind === "warn") return [tone(660, 0.12, at), tone(660, 0.12, at + 0.2)];
    if (kind === "count") return [tone(880, 0.15, at)];
    if (kind === "go") return [tone(1320, 0.45, at)];
    return [tone(1320, 0.2, at), tone(1320, 0.2, at + 0.3), tone(1760, 0.7, at + 0.6)];
  }
  function emomIsFinal(slot) { return !!slot && !slot.leadIn && !emomAfter(slot); }
  function scheduleEmomCues() {
    if (emom.state !== "running" || !audioCtx || !emom.slot) return;
    const now = Date.now();
    const cues = [];
    if (!emom.slot.leadIn && emom.interval > 12) cues.push([10, "warn"]);
    cues.push([3, "count"], [2, "count"], [1, "count"], [0, emomIsFinal(emom.slot) ? "done" : "go"]);
    for (const [offset, kind] of cues) {
      const key = `${emom.endsAt}:${offset}`;
      if (emom.scheduled.has(key)) continue;
      const lead = emom.endsAt - offset * 1000 - now;
      if (lead > 1500 || lead < -250) continue;
      emom.scheduled.set(key, playCue(kind, audioCtx.currentTime + Math.max(0, lead) / 1000));
    }
  }
  function cancelEmomCues() {
    for (const list of emom.scheduled.values()) for (const o of list) { try { o?.stop(); } catch { /* already stopped */ } }
    emom.scheduled.clear();
  }
  async function holdWakeLock() {
    try {
      if (!navigator.wakeLock || emom.wakeLock || document.hidden) return;
      const lock = await navigator.wakeLock.request("screen");
      if (emom.state !== "running") { lock.release(); return; }
      emom.wakeLock = lock;
      lock.addEventListener("release", () => { if (emom.wakeLock === lock) emom.wakeLock = null; });
    } catch { /* keeping the screen on is optional */ }
  }
  function dropWakeLock() { try { emom.wakeLock?.release(); } catch { /* ignore */ } emom.wakeLock = null; }
  function syncSessionCard() {
    const card = $("session-exercise").querySelector("[data-entry-id]");
    if (card) syncEntryFromDOM(card);
  }
  function startEmomTicks() { clearInterval(emom.ticker); emom.ticker = setInterval(emomTick, 200); }
  function startEmom() {
    if (!currentWorkout?.emom) return;
    syncSessionCard();
    const first = emomFindFrom(Number(currentWorkout.activeExerciseIndex) || 0);
    if (!first) { toast("Every working set from here on is already checked. Uncheck sets or go back an exercise to run the timer."); return; }
    ensureAudio(); stopRest(); cancelEmomCues();
    Object.assign(emom, { state:"running", workoutId:currentWorkout.id, slot:{ ...first, leadIn:true }, interval:emomInterval(), endsAt:Date.now() + EMOM_LEAD_IN * 1000 });
    holdWakeLock(); startEmomTicks();
    followEmomSlot();
  }
  function pauseEmom() {
    if (emom.state !== "running") return;
    emom.remaining = Math.max(0, emom.endsAt - Date.now());
    emom.state = "paused";
    clearInterval(emom.ticker); cancelEmomCues(); dropWakeLock();
    renderFocusedSession();
  }
  function resumeEmom() {
    if (emom.state !== "paused") return;
    syncSessionCard();
    ensureAudio(); stopRest();
    const at = emomResolve(emom.slot);
    const active = Number(currentWorkout.activeExerciseIndex) || 0;
    const slotSet = at && at.s >= 0 ? currentWorkout.exercises[at.e].workingSets[at.s] : null;
    if (!at || at.e !== active || !slotSet || slotSet.completed) {
      /* You moved to another exercise (or changed sets) while paused: start there with a fresh lead-in. */
      const next = emomFindFrom(active);
      if (!next) { toast("Every working set from here on is already checked."); return; }
      emom.slot = { ...next, leadIn:true };
      emom.remaining = EMOM_LEAD_IN * 1000;
    }
    emom.state = "running";
    emom.endsAt = Date.now() + emom.remaining;
    holdWakeLock(); startEmomTicks();
    followEmomSlot();
  }
  function stopEmom(render = true) {
    clearInterval(emom.ticker); cancelEmomCues(); dropWakeLock();
    Object.assign(emom, { state:"idle", slot:null, endsAt:0, remaining:0, workoutId:null });
    if (render && currentWorkout?.focusedSession) renderFocusedSession();
  }
  function skipEmom() {
    if (emom.state !== "running") return;
    cancelEmomCues();
    emom.endsAt = Date.now();
    emomTick(true);
  }
  /* Ends the current interval. Returns false when the whole EMOM is finished. */
  function emomBoundary(silent) {
    const finished = emom.slot;
    const final = emomIsFinal(finished);
    if (!silent && !emom.scheduled.has(`${emom.endsAt}:0`) && Date.now() - emom.endsAt < 1500) { ensureAudio(); playCue(final ? "done" : "go"); }
    emom.scheduled.clear();
    if (finished.leadIn) emom.slot = { entryId:finished.entryId, setId:finished.setId };
    else {
      const info = emomSlotInfo(finished);
      if (info) info.set.completed = true;
      emom.slot = emomAfter(finished);
    }
    navigator.vibrate?.(emom.slot ? 250 : [300, 150, 300, 150, 600]);
    if (!emom.slot) {
      clearInterval(emom.ticker); dropWakeLock();
      emom.state = "done";
      toast("EMOM complete. Check your reps, then finish the workout.");
      return false;
    }
    emom.endsAt += emom.interval * 1000;
    return true;
  }
  function emomTick(silent = false) {
    if (emom.state !== "running") return;
    if (emom.workoutId !== currentWorkout?.id) { stopEmom(false); return; }
    if (Date.now() >= emom.endsAt) {
      syncSessionCard();
      /* A throttled background tab can miss several intervals; catch up on all of them. */
      while (emom.state === "running" && Date.now() >= emom.endsAt) if (!emomBoundary(silent)) break;
      followEmomSlot();
      scheduleDraft();
    }
    scheduleEmomCues();
    renderEmomPanel();
  }
  function followEmomSlot() {
    const at = emomResolve(emom.slot);
    if (at && currentWorkout.activeExerciseIndex !== at.e) currentWorkout.activeExerciseIndex = at.e;
    renderFocusedSession();
  }
  function renderEmomPanel() {
    const panel = $("emom-panel");
    const on = !!currentWorkout?.emom && !!currentWorkout.focusedSession;
    panel.hidden = !on;
    if (!on) return;
    if (emom.state !== "idle" && emom.workoutId !== currentWorkout.id) stopEmom(false);
    const iv = emom.state === "idle" || emom.state === "done" ? emomInterval() : emom.interval;
    const unit = emomUnit();
    const st = emom.state;
    const live = st === "running" || st === "paused";
    const ms = st === "running" ? emom.endsAt - Date.now() : st === "paused" ? emom.remaining : st === "done" ? 0 : iv * 1000;
    const secs = Math.max(0, Math.ceil(ms / 1000));
    const slot = live ? emom.slot : emomFindFrom(Number(currentWorkout.activeExerciseIndex) || 0);
    const info = emomSlotInfo(slot);
    const leadIn = live && !!emom.slot?.leadIn;
    /* Intervals still to run after the current one (the lead-in's first set counts as still to run). */
    let after = 0;
    if (slot) {
      let cur = { entryId:slot.entryId, setId:slot.setId };
      if (leadIn || !live) after++;
      for (let guard = 0; guard < 2000 && (cur = emomAfter(cur)); guard++) after++;
    }
    const totalMs = live ? ms + after * iv * 1000 : (after ? after * iv * 1000 : 0);
    let phase;
    if (st === "done") phase = "EMOM COMPLETE";
    else if (leadIn) phase = `GET READY${st === "paused" ? " · PAUSED" : ""}`;
    else if (live && info) phase = `${unit.toUpperCase()} ${info.s + 1} OF ${info.entry.workingSets.length}${st === "paused" ? " · PAUSED" : ""}`;
    else phase = `EMOM · EVERY ${iv === 60 ? "MINUTE" : iv + " SECONDS"}`;
    $("emom-phase").textContent = phase;
    $("emom-clock").textContent = st === "done" ? "Done" : clock(ms);
    const what = info ? `${info.entry.name} · ${info.set.reps || info.set.targetReps} ${/hold/i.test(info.entry.name) ? "sec" : "reps"}${info.entry.perArm ? " per arm" : ""}${info.set.weight !== "" && info.set.weight != null ? ` @ ${fmt(info.set.weight)} lb` : ""}` : "";
    $("emom-detail").textContent = st === "done" ? "All intervals finished." : info ? `${leadIn ? "First: " : ""}${what}` : "Every working set is checked.";
    let next = "";
    /* On an exercise's last set, a box under the timer shows what comes next. */
    let upnext = null;
    if (live && emom.slot) {
      const ni = leadIn ? null : emomSlotInfo(emomAfter(emom.slot));
      if (!leadIn && ni && ni.e === info?.e) next = `Next: ${unit.toLowerCase()} ${ni.s + 1}`;
      if (!leadIn && info && (!ni || ni.e !== info.e)) upnext = ni;
      if (!leadIn && info && !ni) upnext = "final";
      next += `${next ? " · " : ""}Total left ${clock(totalMs)}`;
    } else if (st === "idle" && after) next = `${after} interval${after === 1 ? "" : "s"} · ${clock(totalMs)} total`;
    $("emom-next").textContent = next;
    const box = $("emom-upnext");
    box.hidden = !upnext;
    box.classList.toggle("final", upnext === "final");
    if (upnext === "final") {
      $("emom-upnext-label").textContent = "LAST SET";
      $("emom-upnext-name").textContent = "Last set of the workout";
      $("emom-upnext-detail").textContent = "Finish strong.";
    } else if (upnext) {
      const n = upnext.entry, set = upnext.set, isHold = /hold/i.test(n.name);
      $("emom-upnext-label").textContent = "UP NEXT";
      $("emom-upnext-name").textContent = n.name;
      $("emom-upnext-detail").textContent = `${n.workingSets.length - upnext.s} ${unit.toLowerCase()}${n.workingSets.length - upnext.s === 1 ? "" : "s"} × ${set.reps || set.targetReps} ${isHold ? "sec" : "reps"}${n.perArm ? " per arm" : ""}${set.weight !== "" && set.weight != null ? ` @ ${fmt(set.weight)} lb` : ""}${n.equipment ? ` · ${n.equipment}` : ""}`;
    }
    panel.className = `emom-panel ${st}${leadIn ? " lead-in" : ""}${st === "running" && secs <= 3 ? " count" : st === "running" && !leadIn && secs <= 10 ? " warn" : ""}`;
    const canStart = (st === "idle" || st === "done") && !!slot;
    $("emom-start").hidden = !canStart;
    $("emom-start").textContent = st === "done" ? "Start again" : "Start EMOM";
    $("emom-pause").hidden = st !== "running";
    $("emom-skip").hidden = st !== "running";
    $("emom-resume").hidden = st !== "paused";
    $("emom-stop").hidden = !live;
    /* Highlight the set being worked right now. */
    const current = live && !leadIn ? emom.slot?.setId : null;
    document.querySelectorAll("#session-exercise .set-row").forEach(row => row.classList.toggle("emom-current", row.dataset.setId === current && row.dataset.type === "workingSets"));
  }

  function newSet(weight = "", reps = 5, completed = false, target = 5) {
    return { id: uid(), weight, reps, targetReps: target, completed };
  }
  function newExerciseEntry(exercise, previous) {
    const count = Number(exercise.defaultSets || 5);
    const target = Number(exercise.defaultReps || 5);
    const working = previous?.workingSets?.length
      ? previous.workingSets.map(s => newSet(s.weight, s.reps ?? s.targetReps ?? target, false, target))
      : Array.from({length:count}, () => newSet("", target, false, target));
    const warmups = previous?.warmupSets?.length
      ? previous.warmupSets.map(s => newSet(s.weight, s.reps, false, s.targetReps || s.reps || 5))
      : [];
    return {
      id: uid(), exerciseId: exercise.id, name: exercise.name, barWeight: exerciseBar(exercise), notes: "",
      category: exercise.category || "", equipment: exercise.equipment || "",
      instructions: exercise.instructions || "", defaultSets: count, defaultReps: target,
      warmupSets: warmups, workingSets: working
    };
  }
  async function startWorkout() {
    completing = false;
    document.body.classList.remove("focused-session");
    $("exercise-session").hidden = true;
    currentWorkout = { id:uid(), date:today(), name:"Strength workout", sessionRpe:"", notes:"", exercises:[] };
    $("workout-name").value = currentWorkout.name;
    $("workout-date").value = currentWorkout.date;
    $("workout-rpe").value = "";
    $("workout-notes").value = "";
    renderWorkout();
  }

  async function addExerciseToWorkout(exercise) {
    const previousWorkouts = (await StrengthDB.getAll("workouts")).sort((a,b) => b.date.localeCompare(a.date));
    let previousEntry = null;
    for (const workout of previousWorkouts) {
      previousEntry = workout.exercises?.find(e => e.exerciseId === exercise.id);
      if (previousEntry) break;
    }
    currentWorkout.exercises.push(newExerciseEntry(exercise, previousEntry));
    renderWorkout();
    $("picker-dialog").close();
  }

  function renderSetRows(entry, type) {
    const sets = entry[type];
    const warmup = type === "warmupSets";
    return sets.map((set, i) => `
      <div class="set-row" data-set-id="${set.id}" data-type="${type}">
        <span class="set-num">${i+1}</span>
        <div><label>Weight</label><input type="number" step="0.5" min="0" data-field="weight" value="${escapeHTML(set.weight)}" placeholder="lb"></div>
        <div><label>${warmup ? "Reps" : "Actual reps"}</label><input type="number" step="1" min="0" max="200" data-field="reps" value="${escapeHTML(set.reps)}"></div>
        <div class="check-wrap"><input type="checkbox" data-field="completed" ${set.completed ? "checked" : ""} aria-label="Set completed"></div>
      </div>`).join("");
  }

  function workingHeading(entry) {
    const reps = entry.repRange ? `${entry.repRange[0]}–${entry.repRange[1]}` : entry.defaultReps;
    if (currentWorkout?.emom) {
      const iv = emomInterval(), n = entry.workingSets.length;
      return `EMOM · ${n} ${iv === 60 ? (n === 1 ? "minute" : "minutes") : `× ${iv}s`} · ${reps} ${/hold/i.test(entry.name) ? "sec" : "reps"}${entry.perArm ? " per arm" : ""} each`;
    }
    return `Working sets · target ${entry.defaultSets} × ${reps}${entry.perArm ? " per arm" : ""}`;
  }
  function syncEmomFields() {
    const on = !!currentWorkout?.emom;
    $("workout-emom").checked = on;
    $("workout-emom-fields").hidden = !on;
    if (on && document.activeElement !== $("workout-emom-interval")) $("workout-emom-interval").value = emomInterval();
    $("start-focused-workout").textContent = on ? "Start EMOM workout" : "Start focused workout";
  }
  function renderWorkout() {
    scheduleDraft();
    syncEmomFields();
    if (emom.state !== "idle" && emom.workoutId !== currentWorkout?.id) stopEmom(false);
    const host = $("workout-exercises");
    $("start-focused-workout").hidden = !currentWorkout.exercises.length;
    if (!currentWorkout.exercises.length) {
      host.className = "stack empty-state";
      host.textContent = "Add an exercise to start logging.";
      return;
    }
    host.className = "stack";
    host.innerHTML = currentWorkout.exercises.map(entry => `
      <article class="exercise-card" data-entry-id="${entry.id}">
        <div class="card-top"><div><h3>${escapeHTML(entry.name)}</h3><p class="muted">${escapeHTML(entry.category)}${entry.equipment ? " · " + escapeHTML(entry.equipment) : ""}${entry.barWeight != null ? " · Bar " + fmt(entry.barWeight) + " lb" : ""}</p></div><button class="button small-button danger" data-action="remove-exercise">Remove</button></div>
        ${entry.instructions ? `<p class="hint">${escapeHTML(entry.instructions)}</p>` : ""}
        ${lastNotes[entry.exerciseId] ? `<p class="last-note"><strong>Last time (${escapeHTML(lastNotes[entry.exerciseId].date)}):</strong> ${escapeHTML(lastNotes[entry.exerciseId].text)}</p>` : ""}
        <div class="set-section"><h4>Warm-up sets</h4>
          ${entry.warmupSets.length ? renderSetRows(entry,"warmupSets") : `<p class="muted">No warm-up sets added.</p>`}
          <div class="set-tools"><button class="button small-button" data-action="add-warmup">Add warm-up set</button></div>
        </div>
        <div class="set-section"><h4>${escapeHTML(workingHeading(entry))}</h4>
          ${renderSetRows(entry,"workingSets")}
          <div class="set-tools">
            <button class="button small-button" data-action="add-working">Add set</button>
            <button class="button small-button" data-action="remove-working">Remove last set</button>
            <button class="button small-button" data-action="plates">Plates</button>
            <button class="button small-button" data-action="adjust" data-delta="5">All +5</button>
            <button class="button small-button" data-action="adjust" data-delta="-5">All −5</button>
            <button class="button small-button" data-action="adjust" data-delta="2.5">All +2.5</button>
            <button class="button small-button" data-action="adjust" data-delta="-2.5">All −2.5</button>
          </div>
        </div>
        <label for="note-${entry.id}">Notes for this exercise</label>
        <textarea id="note-${entry.id}" data-entry-note rows="2" maxlength="500" placeholder="Pain, form cues, equipment settings…">${escapeHTML(entry.notes ?? "")}</textarea>
      </article>`).join("");
  }

  function syncEntryFromDOM(card) {
    const entry = currentWorkout.exercises.find(e => e.id === card.dataset.entryId);
    if (!entry) return;
    const noteBox = card.querySelector("[data-entry-note]");
    if (noteBox) entry.notes = noteBox.value;
    card.querySelectorAll(".set-row").forEach(row => {
      const set = entry[row.dataset.type].find(s => s.id === row.dataset.setId);
      if (!set) return;
      row.querySelectorAll("[data-field]").forEach(input => {
        const field = input.dataset.field;
        set[field] = field === "completed" ? input.checked : (input.value === "" ? "" : Number(input.value));
      });
    });
  }

  function enterFocusedSession() {
    if (!currentWorkout?.exercises?.length) { toast("Add an exercise before starting the focused workout."); return; }
    currentWorkout.focusedSession = true;
    currentWorkout.activeExerciseIndex = Math.min(Math.max(Number(currentWorkout.activeExerciseIndex) || 0, 0), currentWorkout.exercises.length - 1);
    while (currentWorkout.activeExerciseIndex < currentWorkout.exercises.length - 1 && allWorkingSetsComplete(currentWorkout.exercises[currentWorkout.activeExerciseIndex])) currentWorkout.activeExerciseIndex++;
    $("exercise-session").hidden = false;
    document.body.classList.add("focused-session");
    renderFocusedSession();
    scheduleDraft();
    window.scrollTo?.(0, 0);
  }
  function exitFocusedSession() {
    if (emom.state === "running") { pauseEmom(); toast("EMOM timer paused."); }
    if (currentWorkout) currentWorkout.focusedSession = false;
    document.body.classList.remove("focused-session");
    $("exercise-session").hidden = true;
    renderWorkout();
    switchView("workout");
  }
  function activeExercise() {
    const i = Math.min(Math.max(Number(currentWorkout?.activeExerciseIndex) || 0, 0), (currentWorkout?.exercises?.length || 1) - 1);
    return currentWorkout?.exercises?.[i] || null;
  }
  function allWorkingSetsComplete(entry) {
    return !!entry?.workingSets?.length && entry.workingSets.every(set => set.completed);
  }
  function renderFocusedSession() {
    if (!currentWorkout?.focusedSession || !currentWorkout.exercises.length) return;
    const index = Math.min(Math.max(Number(currentWorkout.activeExerciseIndex) || 0, 0), currentWorkout.exercises.length - 1);
    currentWorkout.activeExerciseIndex = index;
    const entry = currentWorkout.exercises[index];
    const done = currentWorkout.exercises.filter(allWorkingSetsComplete).length;
    $("session-workout-name").textContent = $("workout-name").value.trim() || currentWorkout.name || "Workout";
    $("session-position").textContent = `Exercise ${index + 1} of ${currentWorkout.exercises.length}`;
    $("session-progress").innerHTML = `<span>${done} of ${currentWorkout.exercises.length} exercises complete</span><div class="progress-track"><span style="width:${Math.round(done / currentWorkout.exercises.length * 100)}%"></span></div>`;
    $("session-exercise").innerHTML = `<article class="exercise-card active-exercise-card" data-entry-id="${entry.id}">
      <div class="card-top"><div><h2>${escapeHTML(entry.name)}</h2><p class="muted">${escapeHTML(entry.category || "")}${entry.equipment ? " · " + escapeHTML(entry.equipment) : ""}${entry.barWeight != null ? " · Bar " + fmt(entry.barWeight) + " lb" : ""}</p></div></div>
      ${entry.instructions ? `<p class="hint">${escapeHTML(entry.instructions)}</p>` : ""}
      ${lastNotes[entry.exerciseId] ? `<p class="last-note"><strong>Last time (${escapeHTML(lastNotes[entry.exerciseId].date)}):</strong> ${escapeHTML(lastNotes[entry.exerciseId].text)}</p>` : ""}
      <div class="set-section"><h4>Warm-up sets</h4>${entry.warmupSets.length ? renderSetRows(entry,"warmupSets") : `<p class="muted">No warm-up sets added.</p>`}
        <div class="set-tools"><button class="button small-button" data-action="add-warmup">Add warm-up set</button></div></div>
      <div class="set-section"><h4>${escapeHTML(workingHeading(entry))}</h4>
        ${renderSetRows(entry,"workingSets")}
        <div class="set-tools"><button class="button small-button" data-action="add-working">Add set</button><button class="button small-button" data-action="remove-working">Remove last set</button>
          <button class="button small-button" data-action="plates">Plates</button>
          <button class="button small-button" data-action="adjust" data-delta="5">All +5</button><button class="button small-button" data-action="adjust" data-delta="-5">All −5</button>
          <button class="button small-button" data-action="adjust" data-delta="2.5">All +2.5</button><button class="button small-button" data-action="adjust" data-delta="-2.5">All −2.5</button></div>
      </div>
      <label for="session-note-${entry.id}">Notes for this exercise</label><textarea id="session-note-${entry.id}" data-entry-note rows="3" maxlength="500" placeholder="Pain, form cues, equipment settings…">${escapeHTML(entry.notes ?? "")}</textarea>
      <p class="hint">${allWorkingSetsComplete(entry) ? "All working sets complete." : `${entry.workingSets.filter(s => s.completed).length} of ${entry.workingSets.length} working sets complete.`}</p>
    </article>`;
    $("session-previous").disabled = index === 0;
    $("session-next").textContent = index === currentWorkout.exercises.length - 1 ? "Last exercise" : "Next exercise";
    $("session-next").disabled = index === currentWorkout.exercises.length - 1;
    $("session-finish").hidden = index !== currentWorkout.exercises.length - 1;
    if (emom.state === "running") { $("session-previous").disabled = true; $("session-next").disabled = true; }
    renderEmomPanel();
  }
  function advanceFocusedExercise(force = false) {
    const entry = activeExercise();
    if (!entry) return;
    if (!force && !allWorkingSetsComplete(entry)) { toast("Complete all working sets first, or use Next exercise to move on manually."); return; }
    if (currentWorkout.activeExerciseIndex < currentWorkout.exercises.length - 1) {
      currentWorkout.activeExerciseIndex++;
      renderFocusedSession(); scheduleDraft();
    } else {
      renderFocusedSession();
      toast("All exercises are complete. Finish the workout when you're ready.");
    }
  }
  function applyFirstSetWeight(entry, row) {
    if (!entry || !row || row.dataset.type !== "workingSets") return false;
    const card = row.closest("[data-entry-id]");
    if (!card) return false;
    const rows = [...card.querySelectorAll('.set-row[data-type="workingSets"]')];
    if (rows[0] !== row) return false;
    const first = entry.workingSets.find(set => set.id === row.dataset.setId);
    if (!first) return false;
    for (const set of entry.workingSets) set.weight = first.weight;
    rows.forEach(setRow => {
      const input = setRow.querySelector('[data-field="weight"]');
      if (input) input.value = first.weight;
    });
    return true;
  }

  function renderExerciseLibraryFilters() {
    const all = { category:libraryCategory, equipment:libraryEquipment, query:libraryQuery };
    const cats = pickerFacet(libraryExercises, categoryLabel, categoryKey, CATEGORY_ORDER);
    const equips = pickerFacet(libraryExercises, equipmentLabel, equipmentKey, EQUIPMENT_ORDER);
    if (libraryCategory && !cats.some(c => c.key === libraryCategory)) libraryCategory = all.category = "";
    if (libraryEquipment && !equips.some(c => c.key === libraryEquipment)) libraryEquipment = all.equipment = "";
    const catCounts = new Map(pickerFacet(filterPickerExercises(libraryExercises, { ...all, category:"" }), categoryLabel, categoryKey, []).map(c => [c.key, c.count]));
    const eqCounts = new Map(pickerFacet(filterPickerExercises(libraryExercises, { ...all, equipment:"" }), equipmentLabel, equipmentKey, []).map(c => [c.key, c.count]));
    const chip = (attr, key, label, count, selected) => `<button type="button" class="chip" ${attr}="${escapeHTML(key)}" aria-pressed="${selected}">${escapeHTML(label)} <span class="muted">${count}</span></button>`;
    const row = (items, counts, attr, selectedKey) => chip(attr, "", "All", [...counts.values()].reduce((a, b) => a + b, 0), selectedKey === "")
      + items.filter(c => counts.get(c.key) || c.key === selectedKey).map(c => chip(attr, c.key, c.label, counts.get(c.key) || 0, c.key === selectedKey)).join("");
    $("exercise-category-filters").innerHTML = row(cats, catCounts, "data-library-cat", libraryCategory);
    $("exercise-equipment-filters").innerHTML = row(equips, eqCounts, "data-library-eq", libraryEquipment);
    const filtered = filterPickerExercises(libraryExercises, all);
    $("exercise-filter-summary").textContent = `Showing ${filtered.length} of ${libraryExercises.length} exercises`;
    $("clear-exercise-filters").disabled = !libraryCategory && !libraryEquipment && !libraryQuery;
  }

  async function renderExercises() {
    libraryExercises = await StrengthDB.getAll("exercises");
    renderExerciseLibraryFilters();
    const list = filterPickerExercises(libraryExercises, { category:libraryCategory, equipment:libraryEquipment, query:libraryQuery });
    $("exercise-list").className = list.length ? "stack" : "stack empty-state";
    $("exercise-list").innerHTML = !libraryExercises.length
      ? `<div class="empty-state">Your exercise library is empty. Add an exercise or import a library.</div>`
      : list.length ? list.map(ex => `
        <article class="exercise-card"><div class="card-top"><div><h3>${escapeHTML(ex.name)}</h3><p class="muted">${escapeHTML(ex.category || "Uncategorized")} · ${escapeHTML(ex.equipment || "Equipment not specified")}</p><p class="muted">Default ${ex.defaultSets || 5} × ${ex.defaultReps || 5}${exerciseBar(ex) !== null ? " · Bar " + fmt(exerciseBar(ex)) + " lb" : ""}</p></div><button class="button small-button" data-edit-exercise="${escapeHTML(ex.id)}">Edit</button></div>
        ${ex.instructions ? `<p class="hint">${escapeHTML(ex.instructions)}</p>` : ""}</article>`).join("")
      : `<div class="empty-state">No exercises match these filters. Try another category or equipment, or clear the search.</div>`;
  }

  function friendlyDate(iso) {
    const d = new Date(`${iso}T00:00:00`);
    return isNaN(d) ? String(iso ?? "") : d.toLocaleDateString(undefined, { weekday:"short", month:"short", day:"numeric", year:"numeric" });
  }
  function workoutCardHTML(w) {
    const exercises = w.exercises || [];
    const top = e => {
      const done = (e.workingSets || []).filter(s => s.completed && Number(s.weight) > 0);
      if (!done.length) return "";
      const t = done.reduce((a, s) => Number(s.weight) > Number(a.weight) ? s : a);
      return ` · top ${fmt(t.weight)} × ${escapeHTML(t.reps)}`;
    };
    return `<article class="history-card"><div class="card-top"><div><h3>${escapeHTML(w.name)}</h3><p class="muted">${escapeHTML(friendlyDate(w.date))} · ${exercises.length} exercise${exercises.length === 1 ? "" : "s"}${w.emom ? " · EMOM" : ""}</p></div><strong>${w.sessionRpe ? "RPE " + escapeHTML(w.sessionRpe) : ""}</strong></div>
      ${exercises.map(e => `<p class="muted"><strong>${escapeHTML(e.name)}</strong> — ${(e.workingSets || []).filter(s => s.completed).length}/${(e.workingSets || []).length} working sets completed${top(e)}</p>${e.notes ? `<p class="hint">Note: ${escapeHTML(e.notes)}</p>` : ""}`).join("")}
      ${w.notes ? `<p class="hint">${escapeHTML(w.notes)}</p>` : ""}
      <div class="set-tools"><button class="button small-button danger" data-delete-workout="${escapeHTML(w.id)}">Delete</button></div></article>`;
  }
  async function renderHistory() {
    const workouts = (await StrengthDB.getAll("workouts")).sort((a, b) => (b.date || "").localeCompare(a.date || "") || (b.createdAt || "").localeCompare(a.createdAt || ""));
    $("history-list").className = workouts.length ? "stack" : "stack empty-state";
    $("history-list").innerHTML = workouts.length ? workouts.map(workoutCardHTML).join("") : "No completed workouts yet.";
  }

  /* ---------- Calendar ---------- */
  const _now = new Date();
  let calMonth = { y:_now.getFullYear(), m:_now.getMonth() }, calSelected = null;
  function monthGrid(y, m) {
    const cells = [];
    for (let i = 0; i < new Date(y, m, 1).getDay(); i++) cells.push(null);
    for (let d = 1; d <= new Date(y, m + 1, 0).getDate(); d++) cells.push(`${y}-${pad2(m + 1)}-${pad2(d)}`);
    return cells;
  }
  async function renderCalendar() {
    const workouts = await StrengthDB.getAll("workouts");
    const byDate = {};
    for (const w of workouts) if (w.date) (byDate[w.date] = byDate[w.date] || []).push(w);
    const { y, m } = calMonth, prefix = `${y}-${pad2(m + 1)}-`, todayIso = today();
    const monthDays = Object.keys(byDate).filter(d => d.startsWith(prefix));
    const monthCount = monthDays.reduce((n, d) => n + byDate[d].length, 0);
    $("cal-title").textContent = new Date(y, m, 1).toLocaleDateString(undefined, { month:"long", year:"numeric" });
    $("cal-summary").textContent = monthCount ? `${monthCount} workout${monthCount === 1 ? "" : "s"} on ${monthDays.length} day${monthDays.length === 1 ? "" : "s"}` : "No workouts this month";
    const dow = ["S", "M", "T", "W", "T", "F", "S"].map(d => `<span class="cal-dow" aria-hidden="true">${d}</span>`).join("");
    const cells = monthGrid(y, m).map(iso => {
      if (!iso) return `<span class="cal-blank"></span>`;
      const list = byDate[iso] || [];
      const marks = list.slice(0, 2).map(w => `<i class="cal-mark">${escapeHTML(w.program?.type || "")}</i>`).join("") + (list.length > 2 ? `<i class="cal-mark">+</i>` : "");
      const label = `${friendlyDate(iso)}${list.length ? `, ${list.length} workout${list.length === 1 ? "" : "s"}` : ""}`;
      return `<button class="cal-day${list.length ? " has" : ""}${iso === todayIso ? " today" : ""}${iso === calSelected ? " selected" : ""}" data-date="${iso}" aria-label="${escapeHTML(label)}"><span>${Number(iso.slice(8))}</span><span class="cal-marks">${marks}</span></button>`;
    }).join("");
    $("cal-grid").innerHTML = dow + cells;
    const detail = $("cal-detail");
    if (!calSelected) { detail.innerHTML = `<p class="hint">Tap a day to see its workouts.</p>`; return; }
    const list = (byDate[calSelected] || []).sort((a, b) => (a.createdAt || "").localeCompare(b.createdAt || ""));
    detail.innerHTML = (list.length ? list.map(workoutCardHTML).join("") : `<div class="empty-state">No workouts logged on ${escapeHTML(friendlyDate(calSelected))}.</div>`)
      + `<button class="button secondary" data-cal-action="log">Log a workout on this date</button>`;
  }
  function calShift(delta) {
    const d = new Date(calMonth.y, calMonth.m + delta, 1);
    calMonth = { y:d.getFullYear(), m:d.getMonth() };
    calSelected = null;
  }

  function snapshotSummary(rec) {
    const d = rec.data || {};
    const workouts = Array.isArray(d.workouts) ? d.workouts : [];
    const last = workouts.map(w => w.date || "").sort().at(-1);
    return { workouts:workouts.length, exercises:(d.exercises || []).length, last,
             text:`${workouts.length} workout${workouts.length === 1 ? "" : "s"} · ${(d.exercises || []).length} exercises${last ? " · last workout " + last : ""}` };
  }
  async function renderBackups() {
    const backups = (await StrengthDB.getAll("backups")).sort((a,b)=>b.createdAt.localeCompare(a.createdAt));
    const safety = backups.filter(b => b.kind === "pre-restore").length;
    $("snapshot-count").textContent = `${backups.length - safety} automatic snapshot${backups.length - safety === 1 ? "" : "s"}`
      + (safety ? ` and ${safety} safety snapshot${safety === 1 ? "" : "s"}` : "") + " stored on this device.";
    $("snapshot-list").innerHTML = backups.length ? backups.map(b => `
      <div class="snapshot-row"><div><strong>${escapeHTML(new Date(b.createdAt).toLocaleString())}</strong>${b.kind === "pre-restore" ? ` <span class="badge">Before restore</span>` : ""}
        <p class="muted">${escapeHTML(snapshotSummary(b).text)}</p></div>
        <div class="set-tools"><button class="button small-button" data-snap-action="restore" data-id="${escapeHTML(b.id)}">Restore</button>
        <button class="button small-button" data-snap-action="download" data-id="${escapeHTML(b.id)}">Download</button></div></div>`).join("")
      : `<p class="muted">No snapshots yet. One is created each time you complete a workout.</p>`;
  }
  async function restoreSnapshot(id) {
    const rec = await StrengthDB.get("backups", id);
    if (!rec) { toast("Snapshot not found."); return; }
    const data = StrengthDB.validateBackup({ app:"Strength Companion", formatVersion:1, data:rec.data });
    const now = snapshotSummary({ data:{ workouts:await StrengthDB.getAll("workouts"), exercises:await StrengthDB.getAll("exercises") } });
    const snap = snapshotSummary(rec);
    if (!confirm(`Restore the snapshot from ${new Date(rec.createdAt).toLocaleString()}?\n\nIt contains ${snap.workouts} workout${snap.workouts === 1 ? "" : "s"}. Your current data (${now.workouts} workout${now.workouts === 1 ? "" : "s"}) will be replaced. A safety snapshot of the current data is saved first so you can undo this.`)) return;
    await StrengthDB.snapshot("pre-restore");
    await StrengthDB.replaceAll(data);
    await refreshAll();
    toast("Snapshot restored. A safety snapshot of your previous data was kept.");
  }
  async function downloadSnapshot(id) {
    const rec = await StrengthDB.get("backups", id);
    if (!rec) { toast("Snapshot not found."); return; }
    downloadJSON(`strength-companion-snapshot-${rec.createdAt.replace(/[:.]/g,"-")}.json`, { app:"Strength Companion", formatVersion:1, exportedAt:rec.createdAt, data:rec.data });
    toast("Snapshot downloaded. You can restore it from a file too.");
  }

  function openExerciseDialog(ex = null) {
    $("exercise-form").dataset.editing = ex ? "yes" : "no";
    $("exercise-dialog-title").textContent = ex ? "Edit exercise" : "Add exercise";
    $("exercise-id").value = ex?.id || "";
    $("exercise-name").value = ex?.name || "";
    $("exercise-category").value = ex?.category || "";
    $("exercise-equipment").value = ex?.equipment || "";
    $("exercise-instructions").value = ex?.instructions || "";
    $("exercise-sets").value = ex?.defaultSets || 5;
    $("exercise-reps").value = ex?.defaultReps || 5;
    $("exercise-bar").value = exerciseBar(ex) ?? "";
    $("delete-exercise").hidden = !ex;
    $("exercise-dialog").showModal();
  }
  /* Past workouts keep their own copy of the exercise name, so history and progress are unaffected. */
  async function deleteExercise(id) {
    const ex = await StrengthDB.get("exercises", id);
    if (!ex) { toast("Exercise not found."); return false; }
    const programs = await StrengthDB.getAll("programs");
    const uses = x => x.exerciseId === ex.id;
    const templates = programs.filter(isTemplate).filter(t => t.exercises.some(uses)).map(t => t.name);
    const customs = programs.filter(isProgram).filter(p => p.days.some(d => d.exercises.some(uses))).map(p => p.name);
    const lift = Object.keys(LIFTS).find(k => program.lifts[k].exerciseId === ex.id);
    const warnings = [];
    if (templates.length) warnings.push(`It is in ${templates.length === 1 ? "the template" : "these templates"}: ${templates.join(", ")}. ${templates.length === 1 ? "That template" : "They"} will skip it.`);
    if (customs.length) warnings.push(`It is in ${customs.length === 1 ? "the program" : "these programs"}: ${customs.join(", ")}. ${customs.length === 1 ? "That program" : "They"} will skip it.`);
    if (lift) warnings.push(`StrongLifts uses it for ${LIFTS[lift].short}, so it will be added back the next time you start a StrongLifts workout.`);
    if (!confirm(`Delete "${ex.name}" from your library? Past workouts and progress keep it.${warnings.length ? "\n\n" + warnings.join("\n\n") : ""}`)) return false;
    await StrengthDB.remove("exercises", ex.id);
    toast(`"${ex.name}" deleted.`);
    return true;
  }
  async function deleteWorkout(id) {
    const w = await StrengthDB.get("workouts", id);
    if (!w) { toast("Workout not found."); return; }
    if (!confirm(`Delete "${w.name}" from ${friendlyDate(w.date)}?\n\nIt is removed from history, the calendar and progress. Program weights are not changed. Automatic snapshots taken before now still contain it.`)) return;
    await StrengthDB.remove("workouts", w.id);
    await loadLastNotes();
    await renderHistory();
    await renderCalendar();
    toast("Workout deleted.");
  }

  async function completeWorkout() {
    if (completing) return;
    if (!currentWorkout.exercises.length) { toast("Add at least one exercise first."); return; }
    completing = true; clearTimeout(draftTimer);
    stopEmom(false);
    const completed = structuredClone(currentWorkout);
    delete completed.focusedSession;
    delete completed.activeExerciseIndex;
    completed.name = $("workout-name").value.trim() || "Strength workout";
    completed.date = $("workout-date").value || today();
    completed.sessionRpe = $("workout-rpe").value;
    completed.notes = $("workout-notes").value.trim();
    completed.createdAt = new Date().toISOString();
    completed.exercises.forEach(e => {
      e.warmupSets = e.warmupSets.map(s=>({...s}));
      e.workingSets = e.workingSets.map(s=>({...s}));
    });
    await StrengthDB.put("workouts", completed);
    await loadLastNotes();
    await clearDraft();
    let progressNotes = [];
    if (completed.program?.id === "stronglifts") { progressNotes = applyProgression(completed); await StrengthDB.put("programs", program); }
    else if (completed.program?.id === "custom") { progressNotes = await applyCustomProgression(completed); await loadCustomPrograms(); }
    await StrengthDB.snapshot();
    let backupResults = [];
    try { backupResults = await runBackups(); } catch (err) { console.error(err); backupResults = ["backup failed"]; }
    toast(`Workout saved. ${progressNotes.length ? "Next: " + progressNotes.join(", ") + ". " : ""}Backups: ${["local snapshot", ...backupResults].join(", ")}.`);
    stopRest(); renderProgramPanel();
    await renderHistory();
    await renderBackups();
    await startWorkout();
  }

  /* Adds built-in exercises that aren't already in the library (matched by id or name), never overwriting existing ones. */
  async function addBuiltInExercises() {
    const library = Array.isArray(window.STRENGTH_DEFAULT_LIBRARY) ? window.STRENGTH_DEFAULT_LIBRARY : [];
    const existing = await StrengthDB.getAll("exercises");
    const ids = new Set(existing.map(e => e.id)), names = new Set(existing.map(e => e.name.toLowerCase()));
    const missing = library.filter(e => !ids.has(e.id) && !names.has(e.name.toLowerCase())).map(e => ({ ...e }));
    if (missing.length) await StrengthDB.putAll("exercises", missing);
    return { added:missing.length, total:library.length };
  }

  async function importExerciseFile() {
    const file = $("exercise-import-file").files[0];
    if (!file) { toast("Choose an exercise JSON file first."); return; }
    const parsed = JSON.parse(await file.text());
    const incoming = Array.isArray(parsed) ? parsed : parsed.exercises;
    if (!Array.isArray(incoming)) throw new Error("Expected an array of exercises.");
    let added = 0, updated = 0, skipped = 0;
    const existing = await StrengthDB.getAll("exercises");
    for (const raw of incoming) {
      if (!raw || typeof raw.name !== "string" || !raw.name.trim()) { skipped++; continue; }
      const byId = raw.id ? existing.find(x=>x.id===raw.id) : null;
      const byName = existing.find(x=>x.name.toLowerCase()===raw.name.trim().toLowerCase());
      const record = {
        id: byId?.id || raw.id || uid(),
        name: raw.name.trim(),
        category: String(raw.category || ""),
        equipment: String(raw.equipment || ""),
        instructions: String(raw.instructions || ""),
        defaultSets: Math.max(1,Math.min(20,Number(raw.defaultSets)||5)),
        defaultReps: Math.max(1,Math.min(100,Number(raw.defaultReps)||5)),
        barWeight: Object.hasOwn(raw, "barWeight") ? parseBar(raw.barWeight) : exerciseBar(byId)
      };
      if (byId) { await StrengthDB.put("exercises",record); updated++; }
      else if (byName) skipped++;
      else { await StrengthDB.put("exercises",record); existing.push(record); added++; }
    }
    $("exercise-import-file").value = "";
    await renderExercises();
    toast(`Import finished: ${added} added, ${updated} updated, ${skipped} skipped.`);
  }

  function bindEvents() {
    document.querySelectorAll(".tab[data-view]").forEach(b=>b.addEventListener("click",()=>switchView(b.dataset.view)));
    $("more-tab").addEventListener("click",e=>{ e.stopPropagation(); toggleMoreMenu(); });
    document.addEventListener("click",e=>{ if(!$("more-menu").hidden && !e.target.closest(".more-wrap")) closeMoreMenu(); });
    document.addEventListener("keydown",e=>{ if(e.key==="Escape" && !$("more-menu").hidden){ closeMoreMenu(); $("more-tab").focus(); } });
    $("new-workout").addEventListener("click",()=>{
      if(currentWorkout.exercises.length && !confirm("Discard the workout in progress and start a blank custom workout?")) return;
      startWorkout();
    });
    $("add-exercise").addEventListener("click",()=>openPicker(null));
    $("picker-dialog").addEventListener("close",()=>{ pickerTarget=null; });
    $("picker-chips").addEventListener("click",e=>{
      const chip=e.target.closest("[data-picker-cat]"); if(!chip)return;
      pickerCategory=chip.dataset.pickerCat; renderPicker();
    });
    $("picker-equipment").addEventListener("click",e=>{
      const chip=e.target.closest("[data-picker-eq]"); if(!chip)return;
      pickerEquipment=chip.dataset.pickerEq; renderPicker();
    });
    $("picker-search").addEventListener("input",()=>{ pickerQuery=$("picker-search").value; renderPicker(); });
    $("exercise-category-filters").addEventListener("click",e=>{
      const chip=e.target.closest("[data-library-cat]"); if(!chip)return;
      libraryCategory=chip.dataset.libraryCat; renderExercises();
    });
    $("exercise-equipment-filters").addEventListener("click",e=>{
      const chip=e.target.closest("[data-library-eq]"); if(!chip)return;
      libraryEquipment=chip.dataset.libraryEq; renderExercises();
    });
    $("exercise-search").addEventListener("input",()=>{ libraryQuery=$("exercise-search").value; renderExercises(); });
    $("clear-exercise-filters").addEventListener("click",()=>{
      libraryCategory=""; libraryEquipment=""; libraryQuery=""; $("exercise-search").value=""; renderExercises();
    });
    $("create-exercise").addEventListener("click",()=>openExerciseDialog());
    $("close-exercise-dialog").addEventListener("click",()=>$("exercise-dialog").close());
    $("cancel-exercise").addEventListener("click",()=>$("exercise-dialog").close());
    $("delete-exercise").addEventListener("click",async()=>{
      try{ if(await deleteExercise($("exercise-id").value)){ $("exercise-dialog").close(); await renderExercises(); } }
      catch(err){ toast(`Could not delete exercise: ${err.message}`); }
    });
    for(const id of ["history-list","cal-detail"]) $(id).addEventListener("click",e=>{
      const b=e.target.closest("[data-delete-workout]"); if(!b)return;
      deleteWorkout(b.dataset.deleteWorkout).catch(err=>toast(`Could not delete workout: ${err.message}`));
    });
    $("close-picker").addEventListener("click",()=>$("picker-dialog").close());
    $("exercise-form").addEventListener("submit",async e=>{
      e.preventDefault();
      const id = $("exercise-id").value || uid();
      const record = {id,name:$("exercise-name").value.trim(),category:$("exercise-category").value.trim(),equipment:$("exercise-equipment").value.trim(),instructions:$("exercise-instructions").value.trim(),defaultSets:Number($("exercise-sets").value),defaultReps:Number($("exercise-reps").value),barWeight:parseBar($("exercise-bar").value)};
      await StrengthDB.put("exercises",record);
      $("exercise-dialog").close(); await renderExercises(); toast("Exercise saved.");
    });
    $("exercise-list").addEventListener("click",async e=>{
      const btn=e.target.closest("[data-edit-exercise]"); if(!btn)return;
      const ex=await StrengthDB.get("exercises",btn.dataset.editExercise); if(ex)openExerciseDialog(ex);
    });
    $("picker-list").addEventListener("click",async e=>{
      const btn=e.target.closest("[data-pick-exercise]"); if(!btn)return;
      const ex=await StrengthDB.get("exercises",btn.dataset.pickExercise); if(ex){ if(pickerTarget) await addExerciseToProgramDraft(ex); else await addExerciseToWorkout(ex); }
    });
    for (const evt of ["input","change"]) $("workout-exercises").addEventListener(evt,e=>{
      const card=e.target.closest("[data-entry-id]"); if(card){syncEntryFromDOM(card);scheduleDraft();}
    });
    $("workout-exercises").addEventListener("change",e=>{
      const card=e.target.closest("[data-entry-id]");
      const entry=card && currentWorkout.exercises.find(x=>x.id===card.dataset.entryId);
      const row=e.target.closest(".set-row");
      if(entry && e.target.dataset.field === "weight" && applyFirstSetWeight(entry,row)) { scheduleDraft(); return; }
      if(e.target.dataset.field!=="completed"||!e.target.checked||!program?.autoRest||currentWorkout.emom)return;
      const r=currentWorkout.program?.rest;
      startRest(row?.dataset.type==="warmupSets"?(r?.warmup??program.restWarmup):(r?.working??program.restWorking));
    });
    $("program-panel").addEventListener("click",e=>{
      if(e.target.closest("[data-action=start-program]")) startProgramWorkout().catch(err=>toast(`Could not start: ${err.message}`));
      if(e.target.closest("[data-action=start-scheduled]")) startScheduledWorkout().catch(err=>toast(`Could not start: ${err.message}`));
      const day=e.target.closest("[data-action=start-day]");
      if(day) startCustomDay(Number(day.dataset.day)).catch(err=>toast(`Could not start: ${err.message}`));
    });
    $("program-panel").addEventListener("change",async e=>{
      const sel=e.target.closest("[data-action=switch-program]"); if(!sel)return;
      try{ await setActiveProgram(sel.value); renderProgramPanel(); toast("Active program changed."); }
      catch(err){ toast(`Could not switch program: ${err.message}`); }
    });
    $("program-form").addEventListener("change",e=>{
      const sel=e.target.closest("[data-weekday-schedule]"); if(!sel)return;
      saveWeeklySchedule(Number(sel.dataset.weekdaySchedule),sel.value).catch(err=>toast(`Could not save schedule: ${err.message}`));
    });
    $("new-program").addEventListener("click",()=>{ programDraft=newProgramDraft(); programScreen={mode:"edit"}; renderProgramTab(); });
    $("program-form").addEventListener("click",e=>{ handleProgramClick(e).catch(err=>{ console.error(err); toast(`Program error: ${err.message}`); }); });
    for(const evt of ["input","change"]) $("program-form").addEventListener(evt,e=>handleProgramEditorInput(e.target));
    $("program-form").addEventListener("click",e=>{ if(e.target.closest("[data-action=save-program]")) saveProgramForm().catch(err=>toast(`Could not save: ${err.message}`)); });
    $("view-calendar").addEventListener("click",async e=>{
      const nav=e.target.closest("[data-cal-nav]"), day=e.target.closest("[data-date]"), act=e.target.closest("[data-cal-action]");
      try{
        if(nav){
          if(nav.dataset.calNav==="today"){ const n=new Date(); calMonth={y:n.getFullYear(),m:n.getMonth()}; calSelected=today(); }
          else calShift(nav.dataset.calNav==="next"?1:-1);
          await renderCalendar();
        } else if(day){ calSelected=day.dataset.date; await renderCalendar(); }
        else if(act && calSelected){
          switchView("workout"); $("workout-date").value=calSelected; scheduleDraft();
          toast(`Workout date set to ${friendlyDate(calSelected)}.`);
        }
      }catch(err){ toast(`Calendar error: ${err.message}`); }
    });
    $("save-template").addEventListener("click",openSaveTemplateDialog);
    $("pick-template").addEventListener("click",()=>openTemplatePicker().catch(err=>toast(`Could not load templates: ${err.message}`)));
    $("close-template-dialog").addEventListener("click",()=>$("template-dialog").close());
    $("cancel-template").addEventListener("click",()=>$("template-dialog").close());
    $("close-template-picker").addEventListener("click",()=>$("template-picker-dialog").close());
    $("template-picker-dialog").addEventListener("close",()=>{ templatePickerTarget=null; });
    $("template-form").addEventListener("submit",e=>{ e.preventDefault(); saveTemplate().catch(err=>toast(`Could not save template: ${err.message}`)); });
    $("template-picker-list").addEventListener("click",async e=>{
      const b=e.target.closest("[data-start-template]"); if(!b)return;
      if(templatePickerTarget){
        const target=templatePickerTarget; templatePickerTarget=null; $("template-picker-dialog").close();
        addTemplateToProgramDay(b.dataset.startTemplate,target.dayIndex).catch(err=>toast(`Could not add template: ${err.message}`));
        return;
      }
      try{ if(await startTemplateWorkout(b.dataset.startTemplate)){ $("template-picker-dialog").close(); switchView("workout"); } }
      catch(err){ toast(`Could not start template: ${err.message}`); }
    });
    $("template-list").addEventListener("click",async e=>{
      const b=e.target.closest("[data-template-action]"); if(!b)return;
      const id=b.dataset.id, action=b.dataset.templateAction;
      try{
        if(action==="start"){ if(await startTemplateWorkout(id)) switchView("workout"); }
        if(action==="rename"){
          const tpl=await StrengthDB.get("programs",id); if(!isTemplate(tpl))return;
          const name=(prompt("Rename template",tpl.name)||"").trim(); if(!name||name===tpl.name)return;
          await StrengthDB.put("programs",{...tpl,name:name.slice(0,60),updatedAt:new Date().toISOString()}); await renderTemplates(); toast("Template renamed.");
        }
        if(action==="delete"){
          const tpl=await StrengthDB.get("programs",id); if(!isTemplate(tpl))return;
          if(tpl.builtin){ toast("Built-in templates can't be deleted."); return; }
          if(!confirm(`Delete template "${tpl.name}"? Past workouts are not affected.`))return;
          await StrengthDB.remove("programs",id); await renderTemplates(); toast("Template deleted.");
        }
      }catch(err){ toast(`Template error: ${err.message}`); }
    });
    $("progress-exercise").addEventListener("change",renderProgress);
    $("progress-metric").addEventListener("change",renderProgress);
    $("plate-exercise").addEventListener("change",()=>{ setPlateBar(); updatePlateResult(); });
    $("plate-target").addEventListener("input",updatePlateResult);
    $("plate-bar").addEventListener("input",updatePlateResult);
    $("plate-quick").addEventListener("click",e=>{ const b=e.target.closest("[data-plate-weight]"); if(b){ $("plate-target").value=b.dataset.plateWeight; updatePlateResult(); } });
    $("plate-edit-settings").addEventListener("click",()=>switchView("settings"));
    $("settings-plates").addEventListener("input",e=>{
      const i=e.target.closest("[data-plate-count]"); if(!i)return;
      const n=Math.min(99,Math.max(0,Math.floor(Number(i.value)||0)));
      $("pcs-"+i.dataset.plateCount).textContent=`${Math.floor(n/2)} per side${n%2?" (1 spare)":""}`;
    });
    $("settings-plates").addEventListener("change",async()=>{
      program.plateCounts=readPlateCounts();
      try{ await StrengthDB.put("programs",program); toast("Plates saved."); }catch(err){ toast(`Could not save plates: ${err.message}`); }
    });
    $("reset-plates").addEventListener("click",async()=>{
      if(!confirm("Reset plate counts to the defaults?"))return;
      program.plateCounts={...DEFAULT_PLATE_COUNTS}; renderSettings();
      try{ await StrengthDB.put("programs",program); toast("Plates reset."); }catch(err){ toast(`Could not save plates: ${err.message}`); }
    });
    $("set-bar").addEventListener("change",async()=>{
      const v=Number($("set-bar").value);
      if(!(v>=0)){ $("set-bar").value=program.barWeight; return; }
      program.barWeight=v;
      try{ await StrengthDB.put("programs",program); toast("Bar weight saved."); }catch(err){ toast(`Could not save: ${err.message}`); }
    });
    $("set-auto-rest").addEventListener("change",async()=>{
      program.autoRest=$("set-auto-rest").checked;
      try{ await StrengthDB.put("programs",program); toast(program.autoRest?"Rest timer will start automatically.":"Rest timer won't start automatically."); }catch(err){ toast(`Could not save: ${err.message}`); }
    });
    for(const [id,key,fallback] of [["set-rest-work","restWorking",180],["set-rest-warm","restWarmup",60]]) $(id).addEventListener("change",async()=>{
      const v=Number($(id).value);
      if(!(v>=10&&v<=900)){ $(id).value=program[key]??fallback; toast("Rest time must be 10 to 900 seconds."); return; }
      program[key]=Math.round(v);
      try{ await StrengthDB.put("programs",program); toast("Rest time saved."); }catch(err){ toast(`Could not save: ${err.message}`); }
    });
    $("cfg-auto-download").addEventListener("change",()=>{
      saveCfg({autoDownload:$("cfg-auto-download").checked});
      toast($("cfg-auto-download").checked?"A backup file will download after each workout.":"Backup file download turned off.");
    });
    $("rest-add").addEventListener("click",()=>adjustRest(30));
    $("rest-sub").addEventListener("click",()=>adjustRest(-30));
    $("rest-skip").addEventListener("click",stopRest);
    document.addEventListener("visibilitychange",()=>{ if(document.hidden) flushDraft(); else { tickRest(); renderProgramPanel(); if(emom.state==="running"){ ensureAudio(); holdWakeLock(); emomTick(); } } });
    window.addEventListener("pagehide",flushDraft);
    for(const id of ["workout-name","workout-date","workout-rpe","workout-notes"]) for(const evt of ["input","change"]) $(id).addEventListener(evt,scheduleDraft);
    $("save-backup-settings").addEventListener("click",()=>{
      const next=readBackupForm();
      if(next.cloudEnabled && !/^https:\/\//i.test(next.cloudUrl)){toast("Cloud URL must start with https://");return;}
      if(next.googleDriveEnabled && !next.googleClientId){toast("Enter a Google OAuth client ID before enabling Google Drive backups.");return;}
      saveCfg(next); renderBackupStatus(); toast("Backup settings saved.");
    });
    $("backup-now").addEventListener("click",async()=>{
      saveCfg(readBackupForm());
      try{const r=await runBackups(); renderBackupStatus(); toast(r.length?`Backup: ${r.join(", ")}.`:"Turn on file download or a cloud backup first.");}
      catch(err){toast(`Backup failed: ${err.message}`);}
    });
    $("test-cloud").addEventListener("click",async()=>{
      saveCfg(readBackupForm());
      try{await cloudPut("connection-test.json",{app:"Strength Companion",test:true,at:new Date().toISOString()}); toast("Custom cloud connection works.");}
      catch(err){toast(`Cloud test failed: ${err.message}`);}
    });
    $("connect-google-drive").addEventListener("click",async()=>{
      saveCfg(readBackupForm());
      try{await connectGoogleDrive();}
      catch(err){console.error(err);toast(`Google Drive: ${err.message}`);renderBackupStatus();}
    });
    $("google-drive-backup-now").addEventListener("click",async()=>{
      try{await uploadGoogleDriveBackup(await StrengthDB.exportAll());toast("Backup uploaded to Google Drive.");}
      catch(err){toast(`Google Drive backup failed: ${err.message}`);saveCfg({pendingGoogleDrive:true,lastGoogleDriveError:err.message});}
      renderBackupStatus();
    });
    $("google-drive-refresh").addEventListener("click",async()=>{
      try{const files=await listGoogleDriveBackups();toast(`${files.length} Google Drive backup${files.length===1?"":"s"} found.`);}
      catch(err){toast(`Could not list Drive backups: ${err.message}`);}
    });
    $("google-drive-restore").addEventListener("click",async()=>{
      const id=$("google-drive-restore-select").value;
      const file=googleDriveFiles.find(f=>f.id===id);
      if(!file){toast("Connect to Google Drive and select a backup first.");return;}
      if(!confirm(`Restore ${file.name}? This replaces the current Strength Companion data. A local safety snapshot will be saved first.`))return;
      try{
        const raw=await driveRequest(`files/${encodeURIComponent(id)}?alt=media`);
        const parsed=typeof raw==="string"?JSON.parse(raw):raw;
        const data=StrengthDB.validateBackup(parsed);
        await StrengthDB.snapshot("pre-restore");
        await StrengthDB.replaceAll(data);
        await refreshAll();
        toast("Google Drive backup restored. A safety snapshot of the previous data was kept.");
      }catch(err){console.error(err);toast(`Google Drive restore failed: ${err.message}`);}
    });
    window.addEventListener("online",()=>{retryPendingCloud();retryPendingGoogleDrive();});
    function handleExerciseAction(btn, focused = false) {
      const card=btn.closest("[data-entry-id]"); if(!card)return;
      const entry=currentWorkout.exercises.find(x=>x.id===card.dataset.entryId); if(!entry)return;
      syncEntryFromDOM(card);
      const action=btn.dataset.action;
      if(action==="plates"){ openPlates(entry.workingSets.find(s=>s.weight!=="")?.weight, entry.exerciseId); return; }
      if(action==="remove-exercise") currentWorkout.exercises=currentWorkout.exercises.filter(x=>x.id!==entry.id);
      if(action==="add-warmup") entry.warmupSets.push(newSet("",5,false,5));
      if(action==="add-working") entry.workingSets.push(newSet(entry.workingSets.at(-1)?.weight ?? "",entry.defaultReps,false,entry.defaultReps));
      if(action==="remove-working" && entry.workingSets.length>1) entry.workingSets.pop();
      if(action==="adjust") { const delta=Number(btn.dataset.delta); entry.workingSets.forEach(s=>{if(s.weight!=="")s.weight=Math.max(0,Number(s.weight)+delta);}); }
      if(focused) renderFocusedSession(); else renderWorkout();
      scheduleDraft();
    }
    $("workout-exercises").addEventListener("click",e=>{
      const btn=e.target.closest("[data-action]"); if(btn) handleExerciseAction(btn,false);
    });
    $("session-exercise").addEventListener("click",e=>{
      const btn=e.target.closest("[data-action]"); if(btn) handleExerciseAction(btn,true);
    });
    $("session-exercise").addEventListener("input",e=>{
      const card=e.target.closest("[data-entry-id]"); if(card){syncEntryFromDOM(card);scheduleDraft();}
    });
    $("session-exercise").addEventListener("change",e=>{
      const card=e.target.closest("[data-entry-id]");
      if(card) syncEntryFromDOM(card);
      const entry=card && currentWorkout.exercises.find(x=>x.id===card.dataset.entryId);
      const row=e.target.closest(".set-row");
      if(entry && e.target.dataset.field === "weight" && applyFirstSetWeight(entry,row)) { scheduleDraft(); return; }
      if(entry && e.target.dataset.field === "completed" && e.target.checked && !currentWorkout.emom) {
        const rest=currentWorkout.program?.rest;
        if(program?.autoRest) startRest(row?.dataset.type === "warmupSets" ? (rest?.warmup ?? program.restWarmup) : (rest?.working ?? program.restWorking));
        if(row?.dataset.type === "workingSets" && allWorkingSetsComplete(entry)) advanceFocusedExercise(true);
      }
      scheduleDraft();
    });
    $("start-focused-workout").addEventListener("click",enterFocusedSession);
    $("workout-emom").addEventListener("change",()=>{
      if($("workout-emom").checked) currentWorkout.emom={ interval:clampInt($("workout-emom-interval").value||60,10,600) };
      else { delete currentWorkout.emom; stopEmom(false); }
      renderWorkout();
    });
    $("workout-emom-interval").addEventListener("change",()=>{
      if(!currentWorkout.emom) return;
      const v=Number($("workout-emom-interval").value);
      if(!(v>=10&&v<=600)){ toast("Interval must be 10 to 600 seconds."); $("workout-emom-interval").value=emomInterval(); return; }
      currentWorkout.emom.interval=Math.round(v);
      if(emom.state!=="idle") toast("The new interval applies the next time you start the timer.");
      renderWorkout();
    });
    $("emom-start").addEventListener("click",startEmom);
    $("emom-pause").addEventListener("click",pauseEmom);
    $("emom-resume").addEventListener("click",resumeEmom);
    $("emom-skip").addEventListener("click",skipEmom);
    $("emom-stop").addEventListener("click",()=>{ if(confirm("Stop the EMOM timer? Checked sets stay checked.")) stopEmom(); });
    $("session-back").addEventListener("click",exitFocusedSession);
    $("session-previous").addEventListener("click",()=>{
      const card=$("session-exercise").querySelector("[data-entry-id]"); if(card)syncEntryFromDOM(card);
      currentWorkout.activeExerciseIndex=Math.max(0,(Number(currentWorkout.activeExerciseIndex)||0)-1);
      renderFocusedSession();scheduleDraft();
    });
    $("session-next").addEventListener("click",()=>{
      const card=$("session-exercise").querySelector("[data-entry-id]"); if(card)syncEntryFromDOM(card);
      if(!allWorkingSetsComplete(activeExercise()) && !confirm("This exercise still has incomplete working sets. Move to the next exercise anyway?"))return;
      advanceFocusedExercise(true);
    });
    $("session-finish").addEventListener("click",async()=>{
      const card=$("session-exercise").querySelector("[data-entry-id]"); if(card)syncEntryFromDOM(card);
      try{await completeWorkout();}catch(err){completing=false;console.error(err);toast(`Could not save workout: ${err.message}`);}
    });
    $("complete-workout").addEventListener("click",async()=>{
      try { await completeWorkout(); } catch(err) { completing = false; console.error(err); toast(`Could not save workout: ${err.message}`); }
    });
    $("add-builtin-exercises").addEventListener("click",async()=>{
      try{
        const r=await addBuiltInExercises(); await renderExercises();
        toast(r.added?`Added ${r.added} built-in exercise${r.added===1?"":"s"}. ${r.total-r.added} were already in your library.`:"You already have every built-in exercise.");
      }catch(err){ toast(`Could not add exercises: ${err.message}`); }
    });
    $("import-exercises").addEventListener("click",async()=>{try{await importExerciseFile();}catch(err){toast(`Import failed: ${err.message}`);}});
    $("snapshot-list").addEventListener("click",async e=>{
      const b=e.target.closest("[data-snap-action]"); if(!b)return;
      try{ if(b.dataset.snapAction==="restore") await restoreSnapshot(b.dataset.id); else await downloadSnapshot(b.dataset.id); await renderBackups(); }
      catch(err){ console.error(err); toast(`Snapshot error: ${err.message}`); }
    });
    $("export-backup").addEventListener("click",async()=>{
      const data=await StrengthDB.exportAll(); downloadJSON(`strength-companion-backup-${today()}.json`,data); toast("Backup export prepared.");
    });
    $("restore-backup").addEventListener("click",async()=>{
      const file=$("restore-file").files[0]; if(!file){toast("Choose a backup file first.");return;}
      if(!confirm("This replaces all current Strength Companion data. Continue?"))return;
      try { const parsed=JSON.parse(await file.text()); const data=StrengthDB.validateBackup(parsed); await StrengthDB.snapshot("pre-restore"); await StrengthDB.replaceAll(data); $("restore-file").value=""; await refreshAll(); toast("Backup restored."); }
      catch(err){toast(`Restore failed: ${err.message}`);}
    });
  }

  async function refreshAll() {
    try { await ensureBuiltinTemplates(); } catch (err) { console.warn("Could not add built-in templates", err); }
    program = await loadProgram();
    await loadCustomPrograms();
    await loadLastNotes();
    renderProgramPanel();
    await renderTemplates();
    await renderExercises(); await renderHistory(); await renderBackups(); await renderCalendar(); renderWorkout();
  }
  async function init() {
    try {
      await StrengthDB.openDB();
      $("db-status").textContent="Offline database ready";
      const count=(await StrengthDB.getAll("exercises")).length;
      if(!count) {
        const starter=[
          ["Barbell squat","Legs","Barbell"],["Bench press","Chest","Barbell"],["Barbell row","Back","Barbell"],["Overhead press","Shoulders","Barbell"],["Deadlift","Posterior chain","Barbell"]
        ];
        await StrengthDB.putAll("exercises",starter.map(([name,category,equipment])=>({id:uid(),name,category,equipment,instructions:"",defaultSets:5,defaultReps:5})));
        await addBuiltInExercises();
      }
      currentWorkout={id:uid(),date:today(),name:"Strength workout",sessionRpe:"",notes:"",exercises:[]};
      $("workout-date").value=today();
      bindEvents(); await refreshAll(); loadBackupForm(); retryPendingCloud(); await restoreDraft();
      if("serviceWorker" in navigator) navigator.serviceWorker.register("./sw.js").catch(err=>console.warn("Service worker registration failed",err));
      if(navigator.storage?.persist) navigator.storage.persist().then(granted=>console.info("Persistent storage:",granted));
    } catch(err) {
      $("db-status").textContent="Database error";
      console.error(err); toast(`Startup failed: ${err.message}`);
    }
  }
  document.addEventListener("DOMContentLoaded",init);
})();
