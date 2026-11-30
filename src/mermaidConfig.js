import { MINDMAP_CSS } from './mindmapTheme.js';

// Carried over from v1.0.4, plus (1.4.0) CSS that styles mindmaps like the
// other diagram types. A diagram's own %%{init}%% themeCSS replaces this.
export const MERMAID_CONFIG = {
  startOnLoad: false,
  securityLevel: 'strict',
  theme: 'default',
  flowchart: { htmlLabels: false },
  themeCSS: MINDMAP_CSS
};
