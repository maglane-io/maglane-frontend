export function animateDialogSections(dialogClass: string): void {
  if (typeof window === 'undefined' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    return;
  }

  requestAnimationFrame(() => {
    const dialog = document.querySelector(`.${dialogClass}`);
    if (!dialog) {
      return;
    }

    const sections = dialog.querySelectorAll<HTMLElement>(
      '.proxy-dialog-heading > *, .proxy-dialog-body > *, .proxy-dialog-footer > *, ' +
      '.bulk-dialog-heading > *, .bulk-dialog-body > *, .bulk-dialog-footer > *, .tag-manager > *'
    );

    sections.forEach((section, index) => {
      section.animate?.(
        [
          {opacity: 0, transform: 'translateY(12px)'},
          {opacity: 1, transform: 'translateY(0)'},
        ],
        {
          duration: 420,
          delay: index * 35,
          easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
          fill: 'backwards',
        },
      );
    });
  });
}
