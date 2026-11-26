import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import postcss from 'postcss';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
// Nguồn token duy nhất của dentAI; Tele không có bảng màu PrimeReact riêng.
const tokens = JSON.parse(readFileSync(resolve(root, '../../../../web/frontend/src/styles/ui-tokens.json'), 'utf8'));
const source = fileURLToPath(import.meta.resolve('primereact/resources/themes/lara-light-blue/theme.css'));
const output = resolve(root, 'src/styles/prime-theme.css');
const rgb = tokens.colors.primary.DEFAULT.slice(1).match(/.{2}/g).map(part => parseInt(part, 16)).join(', ');
const css = readFileSync(source, 'utf8').replace(/\r\n/g, '\n')
  .replace(/@font-face\s*\{[^}]*\}\s*/g, '')
  .replace(/#3b82f6/gi, tokens.colors.primary.DEFAULT).replace(/#2563eb/gi, tokens.colors.primary['600']).replace(/#1d4ed8/gi, tokens.colors.primary['700'])
  .replace(/rgba\(\s*59\s*,\s*130\s*,\s*246\s*,/gi, `rgba(${rgb},`)
  .replace(/"Inter var"/g, `"${tokens.fonts.sans[0]}"`).replace(/font-size: 1rem;/g, `font-size: ${tokens.sizes.controlFont};`).replace(/border-radius: 6px;/g, `border-radius: ${tokens.radii.xl};`);
const ast = postcss.parse(css);
ast.walkAtRules('layer', rule => rule.replaceWith(...rule.nodes));
ast.walkRules(rule => {
  if (rule.parent.type === 'atrule' && /keyframes$/.test(rule.parent.name)) return;
  rule.selectors = rule.selectors.map(selector => selector.includes(':root') ? selector.replace(/:root/g, ':where(.app-ui)') : `:where(.app-ui) ${selector}`);
});
const layer = postcss.atRule({ name: 'layer', params: 'primereact' });
layer.append(postcss.parse(`:where(.app-ui) { --color-primary: ${tokens.colors.primary.DEFAULT}; --color-surface: ${tokens.colors.surface.DEFAULT}; --color-surface-lowest: ${tokens.colors.surface.lowest}; --ui-card-title-size: ${tokens.sizes.cardTitle}; --ui-mobile-control-size: ${tokens.sizes.mobileControlFont}; }`).nodes);
layer.append(...ast.nodes);
mkdirSync(dirname(output), { recursive: true });
writeFileSync(output, '/* Sinh tự động bằng pnpm --filter @app/ui theme:build. */\n' + layer.toString() + '\n');
