const dialog = document.querySelector('#project-dialog');

document.querySelectorAll('.card').forEach(card => {
  card.querySelector('.view').addEventListener('click', () => {
    if (card.dataset.page) {
      window.location.href = card.dataset.page;
      return;
    }
    document.querySelector('#modal-title').textContent = card.dataset.title;
    document.querySelector('#modal-description').textContent = card.dataset.description;
    document.querySelector('#modal-image').src = card.dataset.image;
    document.querySelector('#modal-image').alt = card.dataset.title;
    const download = card.querySelector('.download');
    const modalDownload = document.querySelector('#modal-download');
    if (modalDownload) {
      modalDownload.hidden = !download;
      if (download) modalDownload.href = download.getAttribute('href');
    }
    dialog.showModal();
  });
});

document.querySelector('.modal-close').addEventListener('click', () => dialog.close());
dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
