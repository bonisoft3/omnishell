export default function mount(screen, {signal}) {
  const popup = screen.querySelector('#city-popup');
  popup.addEventListener('toggle', event => {
    if (event.newState === 'open') popup.querySelector('input').focus();
  }, {signal});
  popup.addEventListener('keydown', event => {
    if (!['ArrowDown','ArrowUp','Home','End'].includes(event.key)) return;
    if (event.target.tagName === 'INPUT' && ['Home','End'].includes(event.key)) return;
    const options = [...popup.querySelectorAll('.city-option')];
    if (!options.length) return;
    const current = options.indexOf(event.target);
    const index = event.key === 'Home' ? 0 : event.key === 'End' ? options.length - 1 : event.key === 'ArrowDown' ? (current + 1) % options.length : (current - 1 + options.length) % options.length;
    event.preventDefault();
    options[index].focus();
  }, {signal});
  screen.addEventListener('close', event => {
    if (document.activeElement === document.body || event.target.contains(document.activeElement)) screen.querySelector('#view-saved').focus();
  }, {signal,capture:true});
  const values = new MutationObserver(records => {
    for (const {target} of records) {
      if (target instanceof HTMLInputElement && target.value !== target.getAttribute('value')) target.value = target.getAttribute('value');
    }
  });
  values.observe(screen, {subtree:true, attributes:true, attributeFilter:['value']});
  return () => values.disconnect();
}
