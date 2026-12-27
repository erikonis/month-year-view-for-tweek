// What content.js needs to know about Tweek's page. Presses nothing.

// Tweek's Previous and Next buttons in each of its languages. Matching the exact
// label means an unknown button is never pressed.
const PREVIOUS = ['Previous', 'Předchozí', 'Zurück', 'Anterior', 'Précédent', 'पिछला', 'Precedente', '前へ', '이전', 'Vorige', 'Poprzedni', 'Назад', 'Föregående', 'Önceki', '上一个'];
const NEXT = ['Next', 'Další', 'Weiter', 'Siguiente', 'Suivant', 'अगला', 'Successivo', '次へ', '다음', 'Volgende', 'Następny', 'Próximo', 'Вперёд', 'Nästa', 'Sonraki', '下一个'];

// eslint-disable-next-line no-unused-vars -- used by content.js
function createTracker() {
  // Tweek keeps the id of the open calendar here, shared by all its tabs. A change made
  // by another tab arrives as a storage event and does not count for this one.
  const CALENDAR = 'tweek-last-calendar-id';
  const stored = () => localStorage.getItem(CALENDAR) ?? '';
  let open = stored();
  let before = open;
  let elsewhere = null; // value written by another tab

  const tracker = {
    openedAt: 0, // when this calendar was opened, on the performance clock
    onSwitch() {},
    calendar() {
      const id = stored();
      if (id !== elsewhere) {
        elsewhere = null;
        if (id !== open) setCalendar(id);
      }
      return open;
    },
  };

  function setCalendar(id) {
    before = open;
    open = id;
    tracker.openedAt = performance.now();
    tracker.onSwitch();
  }

  window.addEventListener('storage', ({ key, newValue }) => {
    if (key !== CALENDAR) return;
    elsewhere = newValue ?? '';
    // Seen just before this event arrived, so wrongly taken as ours.
    if (open === elsewhere && open !== before && performance.now() - tracker.openedAt < 1000) setCalendar(before);
  });

  return tracker;
}
