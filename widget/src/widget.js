import widgetCss from './widget.css';
import { mountContactWidget, allowedByDisplayRules, ensureContactFontFaces } from './widget-core.js';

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
  ensureContactFontFaces(document, apiBase);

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
      apiBase, widgetId, host, cssText: widgetCss,
      onEvent(event, data) {
        try {
          fetch(`${api}/events`, { method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ event, ...data }), keepalive: true }).catch(() => {});
        } catch {}
      }
    });
  }
  load();
})();
