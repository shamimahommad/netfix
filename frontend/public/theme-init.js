try {
  var isExplicitLight =
    localStorage.getItem('theme_manual') === '1' &&
    localStorage.getItem('theme') === 'light';
  if (isExplicitLight) {
    document.documentElement.classList.remove('dark');
    document.documentElement.style.colorScheme = 'light';
  } else {
    document.documentElement.classList.add('dark');
    document.documentElement.style.colorScheme = 'dark';
  }
} catch (e) {}
