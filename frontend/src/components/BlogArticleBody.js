import { createElement as h } from 'react';
import blocks from '../content/solo-group-travel.js';

export default function BlogArticleBody() {
    return h('div', { className: 'guide-section blog-copy' },
        h('nav', { className: 'blog-contents', 'aria-label': 'In this article' },
            h('p', null, 'In this article'),
            h('ul', null, blocks.filter(([tag, , id]) => tag === 'h2' && id).map(([, label, id]) =>
                h('li', { key: id }, h('a', { href: '#' + id }, label)))),
        ),
        blocks.map(([tag, value, extra], key) => {
            if (tag === 'table') {
                const [headers, ...rows] = value;
                return h('table', { key, 'aria-label': 'Group travel compared with solo travel' },
                    h('thead', null, h('tr', null, headers.map((header) =>
                        h('th', { key: header, scope: 'col' }, header)))),
                    h('tbody', null, rows.map(([group, solo]) =>
                        h('tr', { key: group }, h('td', null, group), h('td', null, solo)))),
                );
            }
            if (tag === 'ul' || tag === 'ol') {
                return h(tag, { key }, value.map((item) => h('li', { key: item }, item)));
            }
            if (tag === 'link') {
                return h('p', { key }, h('a', { href: extra }, value));
            }
            return h(tag, { key, id: extra }, value);
        }),
    );
}
