# Store listing

Used in both stores. The title and summary come from the package.

## Description

> See your Tweek tasks by month and by year.
>
> Adds Week, Month and Year tabs to tweek.so. No key and no extra account: open Tweek, choose Month.
>
> MONTH
> • Add, edit, complete and delete tasks
> • Set a task's time, colour and note
> • Drag tasks to another day or change their order
> • Right-click a task to add one below it, or to move, copy or delete it
>
> YEAR
> • Twelve small months, darker on busier days
> • Point at a day to see its tasks, click to open its month
>
> Follows your Tweek theme, dark mode, text size and first day of the week.
>
> HOW IT WORKS
> The extension flips through your weeks in Tweek and copies the tasks it sees. When you change a task, it presses Tweek's own buttons for you. Your tasks stay in your browser. There is no server, tracking or advertising. It can stop working when Tweek changes its page.
>
> LIMITS
> Subtasks, repeats, reminders and attachments are edited in Tweek's week view. Repeating tasks can be completed and reordered here. Someday lists are not shown.
>
> Independent project, not affiliated with or endorsed by Tweek.

## Pictures

`1-month.png`, `2-year.png`, `3-task.png`, `4-menu.png`, `5-dark.png`; for Chrome also
the small tile `tile-440x280.png`. `npm run pictures` makes them again.

## Note for the reviewer

> No account is needed: open https://tweek.so, close the welcome card and choose Month at the bottom of the page. Tweek's demo tasks appear and can be changed.
>
> The code is plain JavaScript without a build step or libraries. src/reader.js works the page's own controls, only while the Month or Year view is open. Tasks are kept in storage.local and are not sent anywhere by the extension.
