// Moves the page's date by whole weeks to the middle of the month. Tweek puts its demo
// tasks around today: near the end of a month, some would fall outside the month shown.
export const midMonth = (context, everywhere = false) => {
  const day = new Date().getDate();
  const weeks = day < 8 ? 1 : day > 28 ? -2 : day > 21 ? -1 : 0;
  return context.addInitScript(({ shift, everywhere }) => {
    // The view compares its clock with that of the extension's other parts.
    if (!everywhere && location.host !== 'tweek.so') return;
    const Real = Date;
    globalThis.Date = class extends Real {
      constructor(...args) { if (args.length) super(...args); else super(Real.now() + shift); }
      static now() { return Real.now() + shift; }
    };
  }, { shift: weeks * 7 * 864e5, everywhere });
};
