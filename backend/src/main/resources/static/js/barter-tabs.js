(function () {
  var tabs = document.querySelectorAll('.tabs .tab[data-tab]');
  tabs.forEach(function (tab) {
    tab.addEventListener('click', function () {
      var name = tab.dataset.tab;
      var received = document.getElementById('tab-received');
      var sent = document.getElementById('tab-sent');
      if (received) received.style.display = name === 'received' ? 'block' : 'none';
      if (sent) sent.style.display = name === 'sent' ? 'block' : 'none';
      tabs.forEach(function (item) {
        item.classList.toggle('active', item === tab);
        item.setAttribute('aria-selected', item === tab ? 'true' : 'false');
      });
    });
  });
})();