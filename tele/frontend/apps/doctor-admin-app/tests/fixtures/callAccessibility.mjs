export async function auditCallAccessibility(page) {
  return page.evaluate(() => {
    const visible = node => node.checkVisibility() && node.getBoundingClientRect().width > 2 && node.getBoundingClientRect().height > 2 && !node.closest('[aria-hidden="true"],.sr-only,.p-hidden-accessible');
    const canvas = document.createElement("canvas"); canvas.width = canvas.height = 1;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    const rgba = color => { context.clearRect(0, 0, 1, 1); context.fillStyle = color; context.fillRect(0, 0, 1, 1); return [...context.getImageData(0, 0, 1, 1).data].map((v, i) => i === 3 ? v / 255 : v); };
    const blend = (fg, bg, alpha = fg[3] ?? 1) => fg.slice(0, 3).map((value, i) => value * alpha + bg[i] * (1 - alpha));
    const luminance = rgb => rgb.slice(0, 3).map(v => v / 255).map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4).reduce((sum, v, i) => sum + v * [.2126, .7152, .0722][i], 0);
    const ratio = (a, b) => { const x = luminance(a), y = luminance(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
    const background = chain => chain.slice().reverse().reduce((color, node) => blend(rgba(getComputedStyle(node).backgroundColor), color), [255, 255, 255]);
    function contrast(node, property = "color") {
      const chain = []; for (let item = node; item; item = item.parentElement) chain.push(item);
      const group = chain.findIndex(item => Number(getComputedStyle(item).opacity) < 1);
      const opacity = chain.reduce((value, item) => value * Number(getComputedStyle(item).opacity), 1);
      const bg = background(chain), outside = group < 0 ? bg : background(chain.slice(group + 1));
      return ratio(blend(blend(rgba(getComputedStyle(node)[property]), bg), outside, opacity), blend(bg, outside, opacity));
    }
    const scoped = [...document.querySelectorAll('.doctor-call-workspace *, .dentai-doctor > div > header *, .p-dialog *, .p-confirm-dialog *')].filter(visible);
    const text = scoped.filter(node => [...node.childNodes].some(child => child.nodeType === Node.TEXT_NODE && child.textContent.trim()) && !node.closest('svg,[aria-hidden="true"]')).map(node => ({ text: node.textContent.trim().slice(0, 85), ratio: contrast(node), color: getComputedStyle(node).color })).filter(item => item.text);
    const controls = [...document.querySelectorAll('button,a[href],[role="tab"],[role="button"],input,textarea,summary')].filter(visible).map(node => {
      const r = node.getBoundingClientRect();
      const labelled = node.getAttribute("aria-labelledby")?.split(" ").map(id => document.getElementById(id)?.textContent || "").join(" ");
      return { label: node.getAttribute("aria-label") || labelled || node.innerText?.trim() || node.getAttribute("title") || node.labels?.[0]?.textContent || "", width: r.width, height: r.height, tag: node.tagName, disabled: !!node.disabled };
    });
    const icons = scoped.filter(node => node.tagName.toLowerCase() === "svg" || node.classList.contains("dentai-material-symbol")).map(node => ({ label: node.getAttribute("aria-label") || node.closest("button")?.getAttribute("aria-label") || "decorative", ratio: contrast(node) }));
    const boundaries = scoped.filter(node => node.matches('button,input,textarea,[role="tab"],.image-viewer-viewport')).flatMap(node => {
      const style = getComputedStyle(node);
      const color = rgba(style.borderBottomColor);
      if (parseFloat(style.borderBottomWidth) <= 0 || color[3] === 0) return [];
      const parentBg = background([node.parentElement].filter(Boolean));
      const ownBg = rgba(style.backgroundColor);
      // An opaque button fill can itself define its boundary; decorative card lines are excluded.
      if (ownBg[3] > .99 && ratio(ownBg, parentBg) >= 3) return [];
      return [{ label: node.getAttribute("aria-label") || node.textContent.trim().slice(0, 55), ratio: contrast(node, "borderBottomColor") }];
    });
    return { controls, textFailures: text.filter(item => item.ratio < 4.5), iconFailures: icons.filter(item => item.ratio < 3), boundaryFailures: boundaries.filter(item => item.ratio < 3),
      smallTargets: controls.filter(item => item.width < 43.99 || item.height < 43.99), unlabelled: controls.filter(item => !item.label),
      textMinimum: Math.min(...text.map(item => item.ratio)), iconMinimum: Math.min(...icons.map(item => item.ratio)) };
  });
}
