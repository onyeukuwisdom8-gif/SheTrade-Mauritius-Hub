import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { ClerkProvider } from '@clerk/react';
import { publishableKeyFromHost } from '@clerk/react/internal';
import { shadcn } from '@clerk/themes';
import App from './App.tsx';
import { ThemeProvider } from '@/lib/theme-context';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import './index.css';

const clerkPubKey = publishableKeyFromHost(
  window.location.hostname,
  import.meta.env.VITE_CLERK_PUBLISHABLE_KEY,
);
const clerkProxyUrl = import.meta.env.VITE_CLERK_PROXY_URL;

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // No automatic refresh: data updates only on first load, on a
      // manual Refresh press, or after a user action invalidates it.
      // This preserves scroll position and in-progress form input.
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
      refetchOnMount: false,
      staleTime: 60_000,
    },
  },
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ClerkProvider
      publishableKey={clerkPubKey}
      proxyUrl={clerkProxyUrl}
      appearance={{
        theme: shadcn,
        variables: {
          colorPrimary: '#c89b3c',
          colorForeground: '#1d2430',
          colorMutedForeground: '#6b7280',
          colorBackground: '#ffffff',
          colorInput: '#ffffff',
          colorInputForeground: '#1d2430',
          colorNeutral: '#d9dde5',
          colorDanger: '#b42318',
          borderRadius: '0.75rem',
          fontFamily: 'Inter, ui-sans-serif, system-ui, sans-serif',
        },
        elements: {
          cardBox: 'bg-white rounded-2xl shadow-xl border border-slate-200',
          formButtonPrimary: 'bg-[#c89b3c] hover:bg-[#b58a32] text-slate-950',
          footerActionLink: 'text-[#9b7628] hover:text-[#755a1e]',
        },
      }}
      localization={{
        signIn: {
          start: {
            title: 'Welcome back to SheTrade',
            subtitle: 'Sign in to access your secure account',
          },
        },
        signUp: {
          start: {
            title: 'Create your SheTrade account',
            subtitle: 'Start your secure trading journey',
          },
        },
      }}
      signInUrl={`${import.meta.env.BASE_URL.replace(/\/$/, '')}/sign-in`}
      signUpUrl={`${import.meta.env.BASE_URL.replace(/\/$/, '')}/sign-up`}
    >
      <QueryClientProvider client={queryClient}>
        <ThemeProvider><App /></ThemeProvider>
      </QueryClientProvider>
    </ClerkProvider>
  </StrictMode>
);
