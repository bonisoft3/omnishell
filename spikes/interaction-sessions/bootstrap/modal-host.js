import Modal from 'bootstrap/js/dist/modal.js';

export default function mount(screen) {
  const dialog = screen.querySelector('.modal');
  const modal = Modal.getOrCreateInstance(dialog);
  dialog.dataset.probeReady = 'true';
  return () => modal.dispose();
}
