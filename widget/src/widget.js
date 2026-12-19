import widgetCss from './widget.css';
import { mountContactWidget, allowedByDisplayRules } from './widget-core.js';

(() => {
  'use strict';
  const script = document.currentScript;
  if (!script) return;
  let scriptUrl;
  try { scriptUrl = new URL(script.src, location.href); } catch { return; }
  const widgetId = script.dataset.botId || script.dataset.widgetId || '';
  if (!widgetId) return;
  const registry = window.__chatStudioWidgets = window.__chatStudioWidgets || Object.create(null);
  if (registry[widgetId]) return;
  registry[widgetId] = true;
  let apiBase;
  try {
    apiBase = script.dataset.apiUrl ? new URL(script.dataset.apiUrl, location.href).href.replace(/\/+$/, '') : scriptUrl.origin;
  } catch { return; }
  const api = `${apiBase}/api/public/widget/${encodeURIComponent(widgetId)}`;
  const fontFaces = `@font-face{font-family:'CSInter';src:url('${apiBase}/fonts/inter-latin.woff2') format('woff2');font-weight:100 900;font-style:normal;font-display:swap;unicode-range:U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD;}@font-face{font-family:'CSInter';src:url('${apiBase}/fonts/inter-vietnamese.woff2') format('woff2');font-weight:100 900;font-style:normal;font-display:swap;unicode-range:U+0102-0103,U+0110-0111,U+0128-0129,U+0168-0169,U+01A0-01A1,U+01AF-01B0,U+0300-0301,U+0303-0304,U+0308-0309,U+0323,U+0329,U+1EA0-1EF9,U+20AB;}`;

  async function load() {
    let response;
    try { response = await fetch(`${api}/config`, { method: 'GET', credentials: 'omit', cache: 'no-store', mode: 'cors' }); }
    catch { return; }
    if (!response.ok) return;
    let cfg; try { cfg = await response.json(); } catch { return; }
    if (!cfg || typeof cfg !== 'object') return;
    if (!allowedByDisplayRules(cfg)) return;
    if (!document.body) await new Promise(resolve => document.addEventListener('DOMContentLoaded', resolve, { once: true }));
    const host = document.createElement('div');
    host.id = `chat-studio-${widgetId}`;
    host.setAttribute('data-chat-studio', widgetId);
    host.style.setProperty('all', 'initial', 'important');
    host.style.setProperty('position', 'fixed', 'important'); host.style.setProperty('inset', '0', 'important');
    host.style.setProperty('width', '100%', 'important'); host.style.setProperty('height', '100%', 'important');
    host.style.setProperty('pointer-events', 'none', 'important'); host.style.setProperty('display', 'block', 'important');
    document.body.append(host);
    mountContactWidget(cfg, {
      apiBase, widgetId, host, cssText: widgetCss, fontFaces,
      onEvent(event, data) {
        try {
          fetch(`${api}/events`, { method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ event, ...data }), keepalive: true }).catch(() => {});
        } catch {}
      }
    });
  }
  load();
})();
