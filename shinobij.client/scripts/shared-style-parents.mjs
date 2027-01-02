// Only consecutive flat rules can share a parent. A single parent selector
// keeps the specificity of the original prefix. Stop at pseudo-elements,
// escaped identifiers and existing nesting.
// Only consume whole tokens, including simple arguments to functional pseudo-classes.
const simple = /[.#][\w-]+|\[[\w-]+(?:=(?:"[\w-]+"|'[\w-]+'|[\w-]+))?\]|:(?!before\b|after\b|first-line\b|first-letter\b)[a-z][\w-]*(?![\w(-])|:(?:is|where|not|has)\([.#\w~>+,\s-]+\)/y;
const tag = /[a-z][\w-]*(?=[.#:\[ >~+]|$)/y;
const join = /(?:\s*[>~+]\s*|\s+)/y;
const maxParents = 3;

function prefixes(selector) {
    const result = [];
    let index = 0;
    while (index < selector.length) {
        tag.lastIndex = index;
        if (tag.test(selector)) {
            index = tag.lastIndex;
            if (index >= 4) result.push(selector.slice(0, index));
        }
        while (index < selector.length) {
            simple.lastIndex = index;
            if (!simple.test(selector)) break;
            index = simple.lastIndex;
            if (index >= 4) result.push(selector.slice(0, index));
        }
        join.lastIndex = index;
        if (!join.test(selector)) break;
        index = join.lastIndex;
    }
    return result;
}

export function shareParents(container) {
    const nodes = container.nodes.filter(n => n.type !== 'comment' || n.text.startsWith('!'));
    const lists = nodes.map(node =>
        node.type === 'rule' && !/[\\&]/.test(node.selector) && node.nodes.every(n => n.type === 'decl' || n.type === 'comment')
            ? node.selectors.map(s => s.trim()) : []);
    for (const rule of nodes) {
        if (rule.type === 'atrule' && rule.nodes && /^(media|supports|layer|container)$/.test(rule.name)) shareParents(rule);
    }
    const choices = lists.map(list => prefixes(list[0] ?? ''));

    // Subgroups can reuse a longer path within an outer run. Always measure
    // from the original selector so no partial token or list becomes a parent.
    function group(parent, start, limit, offset, depth) {
        for (let i = start; i < limit;) {
            const rule = nodes[i];
            let best = '', end = i, saving = 0;
            for (const prefix of depth < maxParents ? choices[i] : []) {
                if (prefix.length < offset + 4) continue;
                let count = 0, j = i;
                for (; j < limit && lists[j].length; j++) {
                    if (!lists[j].every(s => s.startsWith(prefix) && (s.length === prefix.length ||
                        /^[\s>~+.\[:#]/.test(s.slice(prefix.length))))) break;
                    count += lists[j].length;
                }
                const cost = prefix.length - offset;
                const bytes = count * (cost - 1) - cost - 2;
                // Prefer a wider run while we can still group its subpaths.
                // At the depth limit there is only room for one saving.
                if (bytes > saving && (j >= end || depth + 1 === maxParents)) {
                    best = prefix;
                    end = j;
                    saving = bytes;
                }
            }
            if (!best) {
                // Later exact matches stay in their own & rule to preserve the cascade.
                if (offset) rule.selector = lists[i].map(s => '&' + s.slice(offset)).join(',');
                i++;
                continue;
            }
            const selector = offset ? '&' + best.slice(offset) : best;
            const wrapper = rule.clone({ selector, nodes: [] });
            parent.insertBefore(rule, wrapper);
            for (let k = i; k < end; k++) wrapper.append(nodes[k]);
            group(wrapper, i, end, best.length, depth + 1);
            // A generated parent has one selector, so its leading exact match
            // can use the parent's declaration block at the same specificity.
            // Keep later matches in order and leave adjacent duplicates together
            // for the minifier to merge.
            const [first, second] = wrapper.nodes;
            if (first.selector === '&' && second?.selector !== '&' &&
                (first.nodes.length > 1 || first.first?.prop !== second?.first?.prop)) {
                // That authored rule already holds its declarations in order, so
                // it takes the parent's place and only its later siblings nest.
                first.selector = selector;
                for (const node of wrapper.nodes.slice(1)) first.append(node);
                wrapper.replaceWith(first);
            }
            i = end;
        }
    }
    group(container, 0, nodes.length, 0, 0);
}
