// X (Twitter) collector for the weekly outlier report.
// Run it with the browser pane's JavaScript tool on an x.com search page while the pane is
// signed in to the Nexus X account (@provewithnexus). Read only: it scrolls and reads posts;
// it never clicks, likes, follows or posts. Ads have no date/link and are skipped.
// Output, one post per line, most liked first:
//   account | date | likes | bookmarks | format | text (120 chars) | post id
// Post link = https://x.com/<account>/status/<post id>
(async () => {
  const num = (s, k) => { const m = s.match(new RegExp('([\\d,]+) ' + k)); return m ? +m[1].replace(/,/g, '') : 0; };
  const seen = new Map();
  for (let i = 0; i < 8; i++) {
    for (const a of document.querySelectorAll('article[data-testid="tweet"]')) {
      const link = [...a.querySelectorAll('a[href*="/status/"]')].map(x => x.getAttribute('href')).find(h => /status\/\d+$/.test(h));
      const time = a.querySelector('time')?.getAttribute('datetime');
      if (!link || !time || seen.has(link)) continue;
      const g = [...a.querySelectorAll('[role="group"]')].map(x => x.getAttribute('aria-label') || '').join(' ');
      seen.set(link, [link.split('/')[1], time.slice(0, 10), num(g, 'likes?'), num(g, 'bookmarks?'),
        a.querySelector('[data-testid="videoPlayer"]') ? 'video' : a.querySelector('[data-testid="tweetPhoto"]') ? 'image' : 'text',
        (a.querySelector('[data-testid="tweetText"]')?.innerText || '').replace(/\s+/g, ' ').slice(0, 120), link.split('/').pop()]);
    }
    window.scrollBy(0, 2500);
    await new Promise(r => setTimeout(r, 1800));
  }
  return [...seen.values()].sort((x, y) => y[2] - x[2]).slice(0, 18).map(r => r.join(' | ')).join('\n');
})()
