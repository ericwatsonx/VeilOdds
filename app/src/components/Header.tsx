import { ConnectButton } from '@rainbow-me/rainbowkit';
import '../styles/Game.css';

export function Header() {
  return (
    <header className="vo-topbar">
      <div className="vo-brand">
        <div className="vo-logo">VeilOdds</div>
        <p className="vo-subtitle">Encrypted dice built on Zama FHEVM</p>
      </div>
      <div className="vo-actions">
        <ConnectButton />
      </div>
    </header>
  );
}
