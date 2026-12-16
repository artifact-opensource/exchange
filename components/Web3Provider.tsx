import React, { ReactNode } from 'react';
import { createWeb3Modal } from '@web3modal/wagmi/react';
import { defaultWagmiConfig } from '@web3modal/wagmi/react/config';
import { WagmiProvider, http } from 'wagmi';
import { base, mainnet } from 'wagmi/chains';
import { fallback } from 'viem';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      retry: 1,
    },
  },
});

// Fallback WalletConnect Cloud project ID
const projectId = import.meta.env.VITE_WALLETCONNECT_PROJECT_ID || 'b56e18d47c72ab683b10814fe9495694';

const metadata = {
  name: 'Artifact Virtual',
  description: 'Artifact Virtual Nexus — Sovereign Treasury & Exchange on Base',
  url: typeof window !== 'undefined' ? window.location.origin : 'https://www.artifactvirtual.com',
  icons: ['https://avatars.githubusercontent.com/u/37784886'],
};

// Base Mainnet is the primary network for Au/Ag & Treasury transactions
const chains = [base, mainnet] as const;

export const wagmiConfig = defaultWagmiConfig({
  chains,
  projectId,
  metadata,
  transports: {
    [base.id]: fallback([
      http('https://mainnet.base.org'),
      http('https://base.llamarpc.com'),
      http('https://1rpc.io/base'),
    ]),
    [mainnet.id]: http(),
  },
  enableInjected: true,
  enableCoinbase: true,
  enableWalletConnect: true,
  enableEIP6963: true,
});

createWeb3Modal({
  wagmiConfig,
  projectId,
  enableAnalytics: false,
  defaultChain: base,
  themeMode: 'dark',
  themeVariables: {
    '--w3m-accent': '#10b981',
    '--w3m-border-radius-master': '2px',
    '--w3m-font-family': 'monospace, -apple-system, BlinkMacSystemFont, sans-serif',
    '--w3m-color-mix': '#050510',
    '--w3m-color-mix-strength': 40,
  },
});

export function Web3Provider({ children }: { children: ReactNode }) {
  return (
    <WagmiProvider config={wagmiConfig}>
      <QueryClientProvider client={queryClient}>
        {children}
      </QueryClientProvider>
    </WagmiProvider>
  );
}

export default Web3Provider;
