// A mixed Word label such as %1.%2) must keep the format of each referenced
// level. docx-preview 0.3.7 applies the current level's format to every counter.
export function correctWordNumberingCss(css) {
  const formats = new Map();
  for (const rule of css.matchAll(/p\.(word-document-num-\d+-\d+):before\s*\{([^}]+)\}/g)) {
    for (const counter of rule[2].matchAll(/counter\((word-document-num-\d+-\d+),\s*([\w-]+)\)/g)) {
      if (counter[1] === rule[1]) formats.set(counter[1], counter[2]);
    }
  }
  return css.replace(/counter\((word-document-num-\d+-\d+),\s*([\w-]+)\)/g, (value, name) =>
    formats.has(name) ? `counter(${name}, ${formats.get(name)})` : value);
}
