// Runs before the page draws, so a saved dark theme never flashes white. The toggle is in main.js.
(function () { var t; try { t = JSON.parse(localStorage.getItem('kandu.theme')); } catch (e) {} if (t !== 'dark' && t !== 'light') t = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'; document.documentElement.dataset.theme = t; })();
