import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './lib/runtimeBootstrap'
import App from './App'
import "@fontsource-variable/geist"
import "@fontsource-variable/geist-mono"
import './index.css'
import { BRAND_NAME } from './lib/brand'

// Suppress noisy development warnings
if (import.meta.env.DEV) {
  const originalLog = console.log;
  const originalWarn = console.warn;
  const originalError = console.error;

  console.log = (...args: any[]) => {
    const message = args[0]?.toString() || '';
    // React prints this once via console.log (not warn) in dev builds.
    if (message.includes('Download the React DevTools')) {
      return;
    }
    originalLog.apply(console, args);
  };

  console.warn = (...args: any[]) => {
    const message = args[0]?.toString() || '';
    // Suppress specific warnings
    if (
      message.includes('React DevTools') ||
      message.includes('use-controllable-state') ||
      message.includes('changing from uncontrolled to controlled') ||
      message.includes('width(0) and height(0) of chart')
    ) {
      return;
    }
    originalWarn.apply(console, args);
  };

  console.error = (...args: any[]) => {
    const message = args[0]?.toString() || '';
    // Suppress specific errors that are actually warnings
    if (
      message.includes('use-controllable-state') ||
      message.includes('changing from uncontrolled to controlled') ||
      // Known Radix bug (@radix-ui/react-navigation-menu@1.2.18): Presence
      // clones a ref onto NavigationMenuViewportItem, a plain function
      // component. Fixed upstream? No — 1.2.18 is latest. Harmless: the ref
      // is silently dropped and the menu works via composedRefs.
      message.includes('Function components cannot be given refs')
    ) {
      return;
    }
    originalError.apply(console, args);
  };
}

document.title = `${BRAND_NAME} | Cloud`

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
