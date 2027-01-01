import { memo, useEffect, useMemo, useRef } from 'react';
import widgetCss from '../../../widget/src/widget.css?raw';
import { mountContactWidget, ensureContactFontFaces } from '../../../widget/src/widget-core.js';
import { resolveContactWidget, buildContactWidgetFromAppearance } from '../../../shared/contact-widget.js';
import { publicLeadCaptureConfig } from '../../../shared/lead-capture.js';
import type { BotConfig } from '../types';

export const ContactWidgetPreview = memo(function ContactWidgetPreview({ config, device, widgetId = 'preview', startOpen = false, previewLeadOpen = false }: { config: BotConfig; device: 'desktop' | 'mobile'; widgetId?: string; startOpen?: boolean; previewLeadOpen?: boolean }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const leadPanelScrollRef = useRef(0);
  const publicConfig = useMemo(() => {
    const a = config.appearance;
    const rawWidget = a.contactWidget || buildContactWidgetFromAppearance(a, { mode: 'ai_chat' });
    const assetUrl = (id: string) => id ? `/api/public/assets/${widgetId}/${id}` : '';
    const contactWidget = (resolveContactWidget as any)(rawWidget, { assetUrl });
    return {
      title: a.title, subtitle: a.subtitle, primaryColor: a.primaryColor, backgroundColor: a.backgroundColor, textColor: a.textColor,
      borderRadius: a.borderRadius, width: a.width, height: a.height, font: a.font, placeholder: a.placeholder, showBranding: a.showBranding,
      assets: { logo: assetUrl(a.assets.logo || ''), avatar: assetUrl(a.assets.avatar || ''), launcher: assetUrl(a.assets.launcher || '') },
      welcomeMessage: config.conversation.welcomeMessage, suggestedQuestions: config.conversation.suggestedQuestions,
      quickReplies: config.conversation.quickReplies.map(reply => ({ id: reply.id, label: reply.label, reply: reply.url ? '' : (reply.reply || reply.label), url: reply.url || '' })),
      offlineMessage: config.conversation.offlineMessage, fallbackMessage: config.conversation.fallbackMessage, businessHours: config.conversation.businessHours,
      showSources: config.conversation.showSources !== false,
      displayRules: a.displayRules, contactWidget, leadCapture: publicLeadCaptureConfig(config.leadCapture, { version: 0 })
    };
  }, [config, widgetId]);
  const serialized = JSON.stringify(publicConfig);

  useEffect(() => {
    const container = hostRef.current; if (!container) return;
    ensureContactFontFaces(document, window.location.origin);
    const host = document.createElement('div');
    host.style.cssText = 'position:absolute;inset:0;pointer-events:none;overflow:hidden;';
    container.append(host);
    let instance: { destroy: () => void } | null = null;
    try {
      instance = mountContactWidget(JSON.parse(serialized), {
        apiBase: window.location.origin,
        widgetId: `preview_${widgetId}`,
        host, cssText: widgetCss, preview: true,
        previewCompact: device === 'mobile' ? 'mobile' : 'desktop',
        previewOpenChat: startOpen, previewLeadOpen
      });
      const leadPanel = host.shadowRoot?.querySelector('.cs-lead-panel') as HTMLElement | null;
      if (leadPanel && leadPanelScrollRef.current) leadPanel.scrollTop = leadPanelScrollRef.current;
    } catch (error) { console.error('Không dựng được Live Preview', error); }
    return () => {
      const leadPanel = host.shadowRoot?.querySelector('.cs-lead-panel') as HTMLElement | null;
      if (leadPanel) leadPanelScrollRef.current = leadPanel.scrollTop;
      try { instance?.destroy(); } catch {} if (host.parentNode) host.parentNode.removeChild(host);
    };
  }, [serialized, device, widgetId, startOpen, previewLeadOpen]);

  return <div ref={hostRef} className="live-widget-host" aria-label="Live Preview widget tương tác" />;
});
