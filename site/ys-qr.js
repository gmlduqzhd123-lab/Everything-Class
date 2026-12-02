// 정적 QR 그림을 사용해 교실 화면에서도 바로 보여 준다.
(() => {
  if (window.YSQr) return;
  const dialog = document.getElementById('site-qr');
  const configuredImage = document.documentElement.dataset.qrSrc;
  if (configuredImage) dialog.querySelector('img').src = configuredImage;

  function open() {
    if (dialog.open) return;
    dialog.querySelector('[data-copy-status]').textContent = '';
    dialog.showModal();
  }

  document.addEventListener('click', (event) => {
    if (!event.target.closest?.('[data-qr]')) return;
    event.preventDefault();
    open();
  });
  window.YSQr = { open };
})();
