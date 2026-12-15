export function buildToast(source, license) {
  const start = '  function createToast(config) {';
  if (source.split(start).length !== 2) throw Error('Unexpected Basecoat toast renderer');
  return '/*! ' + license.trim() + ' */\nexport function initialize(root) {\n' +
    source.slice(source.indexOf('  let toaster;'),source.indexOf(start)) + `
    function createToast({title, description, duration}) {
      const node = tag => root.ownerDocument.createElement(tag);
      const toast = node('li');
      toast.className = 'toast';
      if (duration !== undefined) toast.dataset.duration = String(duration);
      const content = node('div');
      content.className = 'toast-content';
      content.setAttribute('role','status');
      content.setAttribute('aria-atomic','true');
      const section = node('section');
      const heading = node('h2');
      heading.textContent = title;
      section.append(heading);
      if (description) {
        const text = node('p');
        text.textContent = description;
        section.append(text);
      }
      const footer = node('footer');
      const close = node('button');
      close.type = 'button';
      close.textContent = 'Dismiss';
      footer.append(close);
      content.append(section,footer);
      toast.append(content);
      return toast;
    }
    initToaster(root);
    const destroy = root._destroy;
    root._destroy = () => {
      destroy();
      root.replaceChildren();
      root.removeAttribute('data-toaster-initialized');
    };
  }\n`;
}
