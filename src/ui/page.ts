/**
 * The entire UI: one static HTML page with inline CSS and vanilla JS - no framework, no build
 * step, no external script/CDN dependency. Everything after the initial page load (listing hosts,
 * running checks, exporting CSV) happens via fetch() calls to the two endpoints in
 * src/routes/api.ts, and the CSV export itself never leaves the browser - see the
 * downloadCsv() function below.
 *
 * Nothing on this page is persisted client-side either (no localStorage/sessionStorage/cookies):
 * refreshing the page clears everything, consistent with the "information in, tests run, response
 * out" model described in README.md.
 */
export function renderPage(): string {
  return PAGE_HTML;
}

const PAGE_HTML = "<!DOCTYPE html>" +
`<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>PQC Origin Check</title>
<style>
  :root {
    --cf-orange: #f38020;
    --cf-dark: #0d1117;
    --cf-panel: #161b22;
    --cf-border: #30363d;
    --cf-text: #e6edf3;
    --cf-muted: #8b949e;
    --cf-green: #3fb950;
    --cf-red: #f85149;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    background: var(--cf-dark);
    color: var(--cf-text);
    padding: 2rem 1.5rem 4rem;
  }
  main { max-width: 860px; margin: 0 auto; }
  h1 { font-size: 1.5rem; margin-bottom: 0.25rem; }
  .subtitle { color: var(--cf-muted); margin-top: 0; margin-bottom: 1.5rem; font-size: 0.95rem; }
  .panel {
    background: var(--cf-panel);
    border: 1px solid var(--cf-border);
    border-radius: 8px;
    padding: 1.25rem;
    margin-bottom: 1.25rem;
  }
  .panel h2 { font-size: 1rem; margin: 0 0 0.75rem; }
  label { display: block; font-size: 0.85rem; color: var(--cf-muted); margin-bottom: 0.3rem; }
  input[type="text"], input[type="password"] {
    width: 100%;
    padding: 0.5rem 0.6rem;
    background: var(--cf-dark);
    border: 1px solid var(--cf-border);
    border-radius: 6px;
    color: var(--cf-text);
    font-size: 0.9rem;
    margin-bottom: 0.9rem;
  }
  button {
    background: var(--cf-orange);
    color: #1a1a1a;
    border: none;
    border-radius: 6px;
    padding: 0.55rem 1rem;
    font-weight: 600;
    font-size: 0.9rem;
    cursor: pointer;
  }
  button:disabled { opacity: 0.5; cursor: not-allowed; }
  button.secondary { background: transparent; border: 1px solid var(--cf-border); color: var(--cf-text); }
  .hint { font-size: 0.8rem; color: var(--cf-muted); margin-top: -0.4rem; margin-bottom: 0.9rem; }
  .notice {
    border-left: 3px solid var(--cf-orange);
    background: rgba(243, 128, 32, 0.08);
    padding: 0.6rem 0.8rem;
    font-size: 0.85rem;
    color: var(--cf-muted);
    border-radius: 4px;
    margin-bottom: 1.25rem;
  }
  table { width: 100%; border-collapse: collapse; font-size: 0.85rem; }
  th, td { text-align: left; padding: 0.45rem 0.5rem; border-bottom: 1px solid var(--cf-border); }
  th { color: var(--cf-muted); font-weight: 500; }
  .pq-yes { color: var(--cf-green); font-weight: 600; }
  .pq-no { color: var(--cf-red); font-weight: 600; }
  .error-text { color: var(--cf-red); }
  .host-row { display: flex; align-items: center; gap: 0.5rem; padding: 0.3rem 0; }
  .host-row label { margin: 0; color: var(--cf-text); font-size: 0.85rem; cursor: pointer; }
  .actions { display: flex; gap: 0.6rem; margin-top: 0.75rem; flex-wrap: wrap; }
  #status { font-size: 0.85rem; color: var(--cf-muted); margin-top: 0.6rem; min-height: 1.2em; }
  #hostList { max-height: 320px; overflow-y: auto; margin-top: 0.5rem; }
  .badge { font-size: 0.7rem; color: var(--cf-muted); border: 1px solid var(--cf-border); border-radius: 3px; padding: 0 0.3rem; margin-left: 0.4rem; }
</style>
</head>
<body>
<main>
  <h1>PQC Origin Check</h1>
  <p class="subtitle">Client&rarr;Cloudflare Post-Quantum TLS check for a zone's hostnames, via Cloudflare Radar.</p>

  <div class="notice">
    <strong>No data is retained.</strong> Your Account API Token and these results exist only for
    the duration of this session - nothing is written to a database, cache, or log on the server
    side. Use a token scoped only to <code>Zone:DNS:Read</code> for the target zone, and revoke it
    when you're done.
  </div>

  <div class="panel">
    <h2>1. Select hostnames</h2>
    <label for="apiToken">Account API Token</label>
    <input type="password" id="apiToken" placeholder="Scoped to Zone:DNS:Read for the target zone" autocomplete="off" />
    <label for="zoneId">Zone ID</label>
    <input type="text" id="zoneId" placeholder="e.g. 023e105f4ecef8ad9ca31a8372d0c353" autocomplete="off" />
    <button id="loadHostsBtn">Load hostnames</button>
    <div id="loadStatus" class="hint"></div>
    <div id="hostListWrap" style="display:none;">
      <div class="actions">
        <button class="secondary" id="selectAllBtn" type="button">Select all</button>
        <button class="secondary" id="selectNoneBtn" type="button">Select none</button>
      </div>
      <div id="hostList"></div>
    </div>
  </div>

  <div class="panel" id="verifyPanel" style="display:none;">
    <h2>2. Run verification</h2>
    <button id="verifyBtn">Run verification</button>
    <div id="status"></div>
  </div>

  <div class="panel" id="resultsPanel" style="display:none;">
    <h2>3. Results</h2>
    <table id="resultsTable">
      <thead>
        <tr><th>Host</th><th>Post-Quantum?</th><th>Negotiated KEX</th><th>Notes</th></tr>
      </thead>
      <tbody id="resultsBody"></tbody>
    </table>
    <div class="actions">
      <button class="secondary" id="exportBtn" type="button">Export as CSV</button>
    </div>
  </div>
</main>

<script>
(function () {
  var hostnames = [];
  var lastResults = [];

  function el(id) { return document.getElementById(id); }

  function setLoadStatus(msg, isError) {
    var node = el("loadStatus");
    node.textContent = msg;
    node.style.color = isError ? "var(--cf-red)" : "var(--cf-muted)";
  }

  function setStatus(msg, isError) {
    var node = el("status");
    node.textContent = msg;
    node.style.color = isError ? "var(--cf-red)" : "var(--cf-muted)";
  }

  function renderHostList() {
    var wrap = el("hostList");
    wrap.innerHTML = "";
    hostnames.forEach(function (h, i) {
      var row = document.createElement("div");
      row.className = "host-row";
      var checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.id = "host-" + i;
      checkbox.checked = true;
      checkbox.dataset.host = h.name;
      var label = document.createElement("label");
      label.setAttribute("for", "host-" + i);
      label.textContent = h.name;
      var badge = document.createElement("span");
      badge.className = "badge";
      badge.textContent = h.type + (h.proxied ? " \u00b7 proxied" : " \u00b7 DNS only");
      label.appendChild(badge);
      row.appendChild(checkbox);
      row.appendChild(label);
      wrap.appendChild(row);
    });
  }

  el("loadHostsBtn").addEventListener("click", function () {
    var apiToken = el("apiToken").value.trim();
    var zoneId = el("zoneId").value.trim();
    if (!apiToken || !zoneId) {
      setLoadStatus("Enter both an Account API Token and a Zone ID.", true);
      return;
    }
    setLoadStatus("Loading hostnames\u2026", false);
    el("loadHostsBtn").disabled = true;
    fetch("/api/list-hosts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ apiToken: apiToken, zoneId: zoneId }),
    })
      .then(function (res) { return res.json().then(function (body) { return { res: res, body: body }; }); })
      .then(function (result) {
        el("loadHostsBtn").disabled = false;
        if (!result.body.ok) {
          setLoadStatus(result.body.error || "Could not load hostnames.", true);
          return;
        }
        hostnames = result.body.hostnames;
        if (hostnames.length === 0) {
          setLoadStatus("No A/AAAA/CNAME records found in this zone.", true);
          el("hostListWrap").style.display = "none";
          el("verifyPanel").style.display = "none";
          return;
        }
        setLoadStatus(hostnames.length + " hostname(s) found.", false);
        renderHostList();
        el("hostListWrap").style.display = "block";
        el("verifyPanel").style.display = "block";
      })
      .catch(function (err) {
        el("loadHostsBtn").disabled = false;
        setLoadStatus("Request failed: " + err, true);
      });
  });

  el("selectAllBtn").addEventListener("click", function () {
    el("hostList").querySelectorAll("input[type=checkbox]").forEach(function (cb) { cb.checked = true; });
  });
  el("selectNoneBtn").addEventListener("click", function () {
    el("hostList").querySelectorAll("input[type=checkbox]").forEach(function (cb) { cb.checked = false; });
  });

  el("verifyBtn").addEventListener("click", function () {
    var selected = [];
    el("hostList").querySelectorAll("input[type=checkbox]").forEach(function (cb) {
      if (cb.checked) selected.push(cb.dataset.host);
    });
    if (selected.length === 0) {
      setStatus("Select at least one hostname.", true);
      return;
    }
    setStatus("Running Post-Quantum TLS checks on " + selected.length + " host(s)\u2026", false);
    el("verifyBtn").disabled = true;
    fetch("/api/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ hosts: selected }),
    })
      .then(function (res) { return res.json(); })
      .then(function (body) {
        el("verifyBtn").disabled = false;
        if (!body.ok) {
          setStatus(body.error || "Verification failed.", true);
          return;
        }
        lastResults = body.results;
        renderResults(lastResults);
        setStatus("Done.", false);
        el("resultsPanel").style.display = "block";
      })
      .catch(function (err) {
        el("verifyBtn").disabled = false;
        setStatus("Request failed: " + err, true);
      });
  });

  function renderResults(results) {
    var body = el("resultsBody");
    body.innerHTML = "";
    results.forEach(function (r) {
      var tr = document.createElement("tr");
      var notes = [];
      if (r.bugs) {
        if (r.bugs.hrrFailure) notes.push("HRR failure");
        if (r.bugs.splitClientHello) notes.push("split ClientHello rejected");
        if (r.bugs.unknownKeyshare) notes.push("unknown keyshare failure");
      }
      tr.innerHTML =
        "<td>" + escapeHtml(r.host) + "</td>" +
        "<td>" + (r.ok ? (r.pq ? '<span class="pq-yes">Yes</span>' : '<span class="pq-no">No</span>') : "\u2014") + "</td>" +
        "<td>" + (r.ok ? escapeHtml(r.kexName || "") : "\u2014") + "</td>" +
        "<td>" + (r.ok ? (notes.join(", ") || "\u2014") : '<span class="error-text">' + escapeHtml(r.error || "error") + "</span>") + "</td>";
      body.appendChild(tr);
    });
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  // --- CSV export: entirely client-side, built from lastResults already in memory. Never makes
  // another request to the server - the delimited file is generated and downloaded in-browser. ---
  function csvEscape(value) {
    var s = String(value === undefined || value === null ? "" : value);
    if (/[",\\n]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
    return s;
  }

  el("exportBtn").addEventListener("click", function () {
    if (lastResults.length === 0) return;
    var header = ["host", "post_quantum", "negotiated_kex", "hrr_failure", "split_client_hello", "unknown_keyshare", "error"];
    var lines = [header.join(",")];
    lastResults.forEach(function (r) {
      lines.push([
        csvEscape(r.host),
        csvEscape(r.ok ? (r.pq ? "yes" : "no") : ""),
        csvEscape(r.ok ? r.kexName : ""),
        csvEscape(r.ok && r.bugs ? r.bugs.hrrFailure : ""),
        csvEscape(r.ok && r.bugs ? r.bugs.splitClientHello : ""),
        csvEscape(r.ok && r.bugs ? r.bugs.unknownKeyshare : ""),
        csvEscape(r.ok ? "" : r.error),
      ].join(","));
    });
    var csvContent = lines.join("\\r\\n");
    var blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = "pqc-origin-check-results.csv";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  });
})();
</script>
</body>
</html>
`;
