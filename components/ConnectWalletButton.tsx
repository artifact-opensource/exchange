import React from 'react';
import { useAccount, useSwitchChain } from 'wagmi';
import { base } from 'wagmi/chains';
import { useWeb3Modal } from '@web3modal/wagmi/react';
import { Wallet } from 'lucide-react';

interface ConnectWalletButtonProps {
  className?: string;
}

export default function ConnectWalletButton({ className = '' }: ConnectWalletButtonProps) {
  const { address, isConnected, chain } = useAccount();
  const { open } = useWeb3Modal();
  const { switchChain } = useSwitchChain();

  const isWrongNetwork = isConnected && chain?.id !== base.id;

  const handleClick = () => {
    if (isWrongNetwork) {
      switchChain({ chainId: base.id });
    } else {
      open();
    }
  };

  const tooltip = isConnected
    ? isWrongNetwork
      ? `Connected to ${chain?.name || chain?.id} · Click to switch to Base`
      : `Wallet: ${address?.slice(0, 6)}…${address?.slice(-4)} (Base)`
    : 'Connect Web3 Wallet';

  return (
    <button
      onClick={handleClick}
      title={tooltip}
      aria-label="Web3 Wallet"
      className={`group relative flex items-center justify-center p-2 text-white/50 hover:text-white transition-colors duration-300 outline-none focus:outline-none cursor-pointer ${className}`}
    >
      <Wallet
        strokeWidth={1.5}
        className={`w-5 h-5 transition-all duration-300 group-hover:scale-110 ${
          isConnected
            ? isWrongNetwork
              ? 'text-amber-400'
              : 'text-white drop-shadow-[0_0_8px_rgba(255,255,255,0.4)]'
            : 'text-white/60 group-hover:text-white'
        }`}
      />
    </button>
  );
}
