// Keep source order and specificity by sharing only a single, identical
// leading selector between adjacent rules. Never nest under a selector list.
export function shareParents(container) {
    const nodes = [...container.nodes];
    for (let i = 0; i < nodes.length;) {
        const rule = nodes[i];
        if (rule.type === 'atrule' && rule.nodes && /^(media|supports|layer|container)$/.test(rule.name)) shareParents(rule);
        if (rule.type !== 'rule') { i++; continue; }
        const match = rule.selector.trim().match(/^(?:[.#][\w-]+|(?:html|body|main|section|button|input|div|article|header|nav)(?=[.#: ]))(?:[.#][\w-]+|:not\([.#][\w-]+\))*/);
        if (!match || match[0].length < 4) { i++; continue; }
        const parent = match[0], group = [];
        let j = i;
        for (; j < nodes.length; j++) {
            const next = nodes[j];
            if (next.type !== 'rule' || next.selector.includes('\\') || next.nodes.some(n => n.type !== 'decl' && n.type !== 'comment')) break;
            const selectors = next.selectors.map(s => s.trim());
            if (selectors.some(s => s.includes('&'))) break;
            if (!selectors.every(s => s.startsWith(parent) && /^[ >~+.\[:#]/.test(s.slice(parent.length)))) break;
            group.push(selectors.map(s => '&' + s.slice(parent.length)));
        }
        if (group.reduce((n, s) => n + s.length, 0) * (parent.length - 1) <= parent.length + 2) { i++; continue; }
        const wrapper = rule.clone({ selector: parent, nodes: [] });
        container.insertBefore(rule, wrapper);
        for (let k = i; k < j; k++) {
            nodes[k].selector = group[k - i].join(',');
            wrapper.append(nodes[k]);
        }
        i = j;
    }
}
