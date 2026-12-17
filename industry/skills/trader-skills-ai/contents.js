(() => {
  const links = [...document.querySelectorAll('.contents a[href^="#"]')];
  const headings = links.map(link => document.getElementById(link.hash.slice(1)));
  const header = document.querySelector('.site-header');
  const desktop = matchMedia('(min-width: 981px)');
  let active;

  function update() {
    if (!desktop.matches) return;
    const top = header.getBoundingClientRect().bottom;
    const bottom = document.documentElement.clientHeight;
    const atEnd = window.scrollY + bottom >= document.documentElement.scrollHeight - 2;
    let current = 0;
    // Prefer the first visible heading. Between headings, keep the section being read.
    for (const [i, heading] of headings.entries()) {
      const rect = heading.getBoundingClientRect();
      if (rect.top + rect.height / 2 > bottom) break;
      current = i;
      if (rect.top + rect.height / 2 >= top) break;
    }
    if (atEnd) current = links.length - 1;
    if (active === links[current]) return;
    active?.removeAttribute('aria-current');
    active = links[current];
    active.setAttribute('aria-current', 'location');
  }

  window.addEventListener('scroll', update, { passive:true });
  window.addEventListener('resize', update);
  window.addEventListener('pageshow', update);
  update();
})();
