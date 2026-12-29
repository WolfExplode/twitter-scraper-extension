'use strict';

// Understands the output folder: what Chrome's folder listings, notes and scraped.json say.
var TS = globalThis.TS || (globalThis.TS = {});

(() => {
    const STATUS = 'scraped.json';

    const fileUrl = (path) => {
        const [first, ...rest] = path.replace(/[\\/]+/g, '/').replace(/^\//, '').split('/');
        return `file:///${[/^[a-z]:$/i.test(first) ? first : encodeURIComponent(first), ...rest.map(encodeURIComponent)].join('/')}`;
    };

    // What was typed as the output folder. Gives its place in Downloads as `name`, or its full `path` if elsewhere.
    function readOutput(text, downloads) {
        const typed = text.trim().replace(/^"(.*)"$/, '$1').replace(/\\/g, '/').replace(/(?<=[^:/])\/+$/, '');
        const root = `${downloads}/`;
        if (`${typed}/`.toLowerCase() === root.toLowerCase()) throw new Error('Choose a folder inside of Downloads, not Downloads itself');
        const inside = typed.toLowerCase().startsWith(root.toLowerCase());
        if (!inside && /^([a-z]:|\/)/i.test(typed)) return { name: '', path: typed };
        const name = (inside ? typed.slice(root.length) : typed).split('/').map(TS.folderName).filter(Boolean).join('/');
        return { name: name || 'twitter', path: '' };
    }

    // Chrome shows a folder as a page with one addRow("name","address",isFolder,…) for each thing in it.
    function readListing(html) {
        const out = [];
        for (const m of html.matchAll(/^<script>addRow\((.*)\);<\/script>\r?$/gm)) {
            try {
                const [name, , folder] = JSON.parse(`[${m[1]}]`);
                if (name !== '..' && name !== '.') out.push({ name, folder: !!folder });
            } catch { /* not a file */ }
        }
        return out;
    }

    // Posts at the left edge, not those that are only quoted. Replies have no link, so no id.
    const noteIds = (text) => [...text.matchAll(/^(?:!\[[^\n]*?)?\*\*@[^\n]*?\/status\/(\d+)/gm)].map((m) => m[1]);

    // The folder of an account has its @name in it.
    function folderFor(handle, folders) {
        const name = new RegExp(`@${handle}(?!\\w)`, 'i');
        return folders.find((f) => name.test(f)) || '';
    }

    function readStatus(text) {
        const { posts } = JSON.parse(text);
        if (!Array.isArray(posts)) throw new Error(`${STATUS} has no list of posts`);
        return posts.map(String);
    }

    const writeStatus = (handle, posts) => JSON.stringify({ account: handle, posts: [...new Set(posts)].sort((a, b) => b.length - a.length || (a < b ? 1 : -1)) }, null, 1) + '\n';

    Object.assign(TS, { STATUS, fileUrl, readOutput, readListing, noteIds, folderFor, readStatus, writeStatus });
})();
