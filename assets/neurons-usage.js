(() => {
  const LIMIT = 10000;
  const style = document.createElement('style');
  style.textContent = `
    #neurons-usage{position:fixed;z-index:1000;top:12px;right:16px;width:min(330px,calc(100vw - 32px));padding:10px 12px;border:1px solid var(--line,#d5dce6);border-radius:12px;background:color-mix(in srgb,var(--surface,#fff) 94%,transparent);box-shadow:0 8px 24px rgba(15,27,45,.14);font:12px/1.35 system-ui,-apple-system,"Segoe UI",sans-serif;color:var(--ink,#0f1b2d);backdrop-filter:blur(8px)}
    #neurons-usage .nu-head{display:flex;align-items:center;justify-content:space-between;gap:8px;font-weight:700}
    #neurons-usage .nu-state{font-size:11px;color:var(--muted,#5a6a80);font-weight:500;text-align:right}
    #neurons-usage .nu-values{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:7px}
    #neurons-usage .nu-value{padding:6px 8px;border-radius:8px;background:var(--surface2,#f3f5f9)}
    #neurons-usage .nu-value b{display:block;font-size:12px}
    #neurons-usage .nu-value span{display:block;margin-top:2px;color:var(--muted,#5a6a80);font-size:11px}
    #neurons-usage .nu-bar{height:6px;margin-top:8px;border-radius:99px;overflow:hidden;background:var(--surface2,#f3f5f9);border:1px solid var(--line,#d5dce6)}
    #neurons-usage .nu-bar i{display:block;height:100%;width:0;background:var(--ok,#12805c);transition:width .25s}
    #neurons-usage.is-unknown .nu-bar i{width:100%;background:repeating-linear-gradient(135deg,var(--muted,#5a6a80) 0 7px,transparent 7px 14px);opacity:.35}
    #neurons-usage.is-warning .nu-bar i{background:var(--danger,#c0341d)}
    #neurons-usage .nu-note{margin-top:6px;color:var(--muted,#5a6a80);font-size:10.5px}
    @media (max-width:700px){#neurons-usage{top:8px;right:8px;width:min(290px,calc(100vw - 16px));padding:8px 10px}.app{padding-top:72px!important}#neurons-usage .nu-values{gap:5px}}
  `;
  document.head.appendChild(style);
  const root = document.getElementById('neurons-usage');
  if (!root) return;
  const render = (data) => {
    const available = data?.available === true && Number.isFinite(Number(data.used)) && Number.isFinite(Number(data.remaining));
    const used = available ? Math.max(0, Number(data.used)) : null;
    const remaining = available ? Math.max(0, Number(data.remaining)) : null;
    const percent = available ? Math.min(100, Math.max(0, used / LIMIT * 100)) : 0;
    root.classList.toggle('is-unknown', !available);
    root.classList.toggle('is-warning', available && remaining <= LIMIT * .2);
    root.innerHTML = `<div class="nu-head"><span>Günlük AI Kotası</span><span class="nu-state">${available ? (remaining <= LIMIT * .2 ? 'Kota azalıyor' : 'Hesap geneli') : 'Kullanım verisi alınamıyor'}</span></div><div class="nu-values"><div class="nu-value"><b>Kullanılan</b><span>${available ? used.toLocaleString('tr-TR') : '—'} Neurons</span></div><div class="nu-value"><b>Kalan</b><span>${available ? remaining.toLocaleString('tr-TR') : '—'} Neurons</span></div></div><div class="nu-bar" role="progressbar" aria-label="Günlük AI Neurons kullanımı" aria-valuemin="0" aria-valuemax="${LIMIT}" aria-valuenow="${available ? used : 0}"><i style="width:${percent}%"></i></div><div class="nu-note">Limit: ${LIMIT.toLocaleString('tr-TR')} Neurons · Planlanan yenileme: 03:00 TSİ / 00:00 UTC${data?.resetVerified === false ? ' · sıfırlama doğrulanmadı' : ''}</div>`;
  };
  const load = async () => {
    try {
      const response = await fetch('/api/usage', { cache: 'no-store', headers: { Accept: 'application/json' } });
      const data = await response.json();
      render(data);
    } catch {
      render({ available: false, resetVerified: false });
    }
  };
  render({ available: false, resetVerified: false });
  load();
  setInterval(load, 60000);
  window.addEventListener('solaris-ai-usage-refresh', load);
  try { new BroadcastChannel('solaris-ai-usage').addEventListener('message', load); } catch {}
})();
