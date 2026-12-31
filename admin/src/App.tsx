import { createBrowserRouter, Link, RouterProvider, useParams } from 'react-router-dom';
import { AuthProvider, RequireAuth } from './auth';
import { ToastProvider } from './ui';
import { AppShell } from './components/AppShell';
import { BotLayout } from './components/BotLayout';
import { Login } from './pages/Login';
import { Overview } from './pages/Overview';
import { Chatbots } from './pages/Chatbots';
import { Conversations } from './pages/Conversations';
import { Analytics } from './pages/Analytics';
import { Settings } from './pages/Settings';
import { BotOverview } from './pages/bot/BotOverview';
import { AIConfig } from './pages/bot/AIConfig';
import { Knowledge } from './pages/bot/Knowledge';
import { Appearance } from './pages/bot/Appearance';
import { Playground } from './pages/bot/Playground';
import { Installation } from './pages/bot/Installation';
import { BotSettings } from './pages/bot/BotSettings';
import { BotCache } from './pages/bot/BotCache';
import { LeadCapture } from './pages/bot/LeadCapture';
import { Leads } from './pages/Leads';

function NotFound() {
  return <div className="page-loading" style={{ flexDirection: 'column', textAlign: 'center' }}><div style={{ fontSize: 32, fontWeight: 650 }}>404</div><p className="muted">Trang bạn tìm không tồn tại.</p><Link to="/" className="btn btn-primary btn-sm">Về trang tổng quan</Link></div>;
}

const router = createBrowserRouter([
  { path: '/login', element: <Login /> },
  {
    element: <RequireAuth />,
    children: [{
      element: <AppShell />,
      children: [
        { index: true, element: <Overview /> },
        { path: 'chatbots', element: <Chatbots /> },
        { path: 'conversations', element: <Conversations /> },
        { path: 'analytics', element: <Analytics /> },
        { path: 'leads', element: <Leads /> },
        { path: 'settings', element: <Settings /> },
        {
          path: 'bots/:botId', element: <BotLayout />,
          children: [
            { index: true, element: <BotOverview /> },
            { path: 'ai', element: <AIConfig /> },
            { path: 'knowledge', element: <Knowledge /> },
            { path: 'appearance', element: <Appearance /> },
            { path: 'playground', element: <Playground /> },
            { path: 'conversations', element: <ConversationsWrapper /> },
            { path: 'leads', element: <LeadsWrapper /> },
            { path: 'lead-capture', element: <LeadCapture /> },
            { path: 'analytics', element: <AnalyticsWrapper /> },
            { path: 'installation', element: <Installation /> },
            { path: 'cache', element: <BotCache /> },
            { path: 'settings', element: <BotSettings /> }
          ]
        }
      ]
    }]
  },
  { path: '*', element: <NotFound /> }
], { basename: '/admin' });

function ConversationsWrapper() {
  const { botId } = useParams();
  return <Conversations fixedBotId={botId} />;
}
function AnalyticsWrapper() {
  const { botId } = useParams();
  return <Analytics fixedBotId={botId} />;
}
function LeadsWrapper() {
  const { botId } = useParams();
  return <Leads fixedBotId={botId} />;
}

export function App() {
  return <AuthProvider><ToastProvider><RouterProvider router={router} /></ToastProvider></AuthProvider>;
}
