import { getDefaultConfig } from '@rainbow-me/rainbowkit';
import { sepolia } from 'wagmi/chains';

export const config = getDefaultConfig({
  appName: 'VeilOdds',
  projectId: '0f3b1c9307d44b0fa4a2f7c8a7f5b123',
  chains: [sepolia],
  ssr: false,
});
