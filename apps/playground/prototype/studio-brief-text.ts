// A made-up product's long brief, the length and shape real briefs reach (about 18 KB), with the
// one-line `> Summary:` the agent writes under each heading: drawn data for the studio's Brief
// scenes. Lantern, its people and its prices are invented.
export const longBrief = `# Brief: Lantern

One page, agreed before the work. This file is stage 1 and the sentence every later decision is
tested against. Drawn from the owner's first notes and the journeys they sketched; the long draft
of ideas stays aside for later phases.

## The idea

> Summary: Lantern fills volunteer shifts for small community groups. Volunteers take shifts from a link on their phones; the organizer sees who is coming, who is late and what is still empty.

Lantern fills volunteer shifts for small community groups, and keeps everyone on time. A
organizer posts the week's shifts (the Saturday food sort, the Tuesday reading hour, the
match-day kiosk), and volunteers pick the ones they can do from their phones in a few taps. Lantern
reminds them the day before and two hours before, offers a dropped shift to the next people who
said they might help, and shows the organizer one screen with who is coming, who is late and
which shifts are still empty.

It works without an app download: a volunteer opens a link from a text or an email, signs in with
a code, and is done. Organizers use it in a browser on a laptop or a phone.

**The line (draft):** "Every shift filled, nobody chased."

**Where it's going (owner):** the one place a small group runs its people: shifts, the training
each role needs, hours for the annual report, and thanks that people actually notice, without a
spreadsheet or a group chat holding it together.

## Who it is for

> Summary: Organizers (console): one or two per group, scheduling in the evenings.
> Summary: Volunteers (app): phone first, from a link. No password.
> Summary: The treasurer (console): hours for the grant report, once a year.

- **First: organizers of small volunteer groups,** usually volunteers themselves: food banks,
  youth sports clubs, community gardens, theatre companies, tenants' associations. Between ten and
  two hundred volunteers, one or two people doing the scheduling in the evenings. They will not
  tolerate a long setup, a price per volunteer, training sessions, or anything that makes their
  volunteers create an account and remember a password.
- **Second: the volunteers,** who want to see what is open, take a shift in under a minute, swap
  one when life happens, and never be nagged for a shift they already gave away.
- **Later: the group's board or treasurer,** who needs the year's volunteer hours for a grant
  report, and larger organizations with several sites and paid staff.

What they already use today, and what Lantern does with it:

- **Organizers today** keep a shared spreadsheet, post the week in a group chat, chase the gaps
  one message at a time, and rebuild the hours from memory at the end of the year.
- **Volunteers today** scroll a busy chat to find the sign-up message, reply "I can do Saturday",
  and hope somebody updated the sheet.

Lantern replaces:

- The shared spreadsheet of shifts and names.
- Posting the week in the group chat and chasing gaps by hand.
- Reminder texts sent one at a time the night before.
- Counting hours at the end of the year from memory and old messages.

Keep using it:

- The group chat, for everything that is not a shift: Lantern posts a link to the week, nothing
  more.
- Their own email and texts: Lantern sends from the group's name, and replies go to the
  organizer.
- The accounting tool or spreadsheet the treasurer already keeps: Lantern exports hours, it does
  not become the books.

## The jobs

> Summary: Five jobs, in the organizer’s words.

1. "Post next week's shifts in five minutes, from last week's."
2. "Take a shift I can do, from a link, without an account or a password."
3. "Someone dropped Saturday: find a replacement without me sending twenty messages."
4. "Who is coming today, and who is late?", on one screen, at the door.
5. "How many hours did we give this year?", for the grant report, by role and by month.

## Read-back

> Summary: The whole brief in one paragraph, confirmed by the owner.

Lantern is for the organizers of small volunteer groups and the volunteers they schedule. In a
normal week the organizer copies last week's shifts, changes what changed and posts a link to
the group chat; volunteers open it on their phones, sign in with a code and take what they can.
Lantern reminds them twice, offers a dropped shift to the people who said "maybe", and on the day
shows the organizer who is in, who is late and what is still empty. At the end of the year the
treasurer downloads the hours by role and by month. Lantern replaces the shared spreadsheet,
chasing in the chat, one-by-one reminder texts and counting hours from memory; groups keep their
chat, their email and their own books.

Owner confirmation: confirmed by the owner ("Looks right. Make the plan").

## B2B or B2C

> Summary: B2B: the group is the customer; volunteers use it free and never see a price.

B2B: the customer is the group, and its organizers run it. Volunteers use it for free and never
pay, and never see a price.

## How it earns

> Summary: Free up to 40 volunteers a month. Above that, $12 a month per group, never per volunteer.

Free for a group with up to 40 active volunteers in a month, with every feature. Above that, $12 a
month per group, whatever its size, billed to the group's card or invoiced once a year. Text
reminders are included up to 500 a month; past that they are passed on at cost. No price per
volunteer, ever: groups grow by asking more people to help, and the price must never punish that.

Prices are the owner's to approve, and change only with a month's notice to every paying group.

## Must do

> Summary: Post next week’s shifts from last week’s
> Summary: Take a shift in two taps, with no password
> Summary: A dropped shift offered to the next people
> Summary: Today: who is in, who is late, what is empty

The first release does two jobs well: **filling the week's shifts** and **the day itself**,
because those are the hours an organizer loses every week.

### Filling the week

1. Create a group: its name, its roles (sorter, driver, reader, kiosk) and the places it works
   from. An organizer can invite a second organizer.
2. Post shifts: a role, a place, a start and an end, and how many people it needs. Copy last
   week's in one step, then change what changed.
3. A link to the week that anyone in the group can open, and that the organizer posts wherever
   the group already talks.
4. Volunteers sign in with a code sent to their phone or email: no password, no app to install.
   The first time, Lantern asks only for a name and how to reach them.
5. Take a shift in two taps; see "your shifts" at the top; add it to the phone's calendar.
6. Roles that need training: a shift for drivers is offered only to people the organizer marked
   as trained drivers.
7. "Maybe" lists: a volunteer can say they might help on Saturdays without committing, and is
   asked first when a Saturday shift opens up.

### When plans change

8. Drop a shift, with an optional line for the organizer. Within a day of the shift, Lantern
   asks the volunteer to confirm they cannot come, so a drop is never a mis-tap.
9. A dropped shift is offered to the "maybe" list first, then to everyone in the role, one wave
   at a time, and the first to take it gets it. The organizer sees each wave and can stop it.
10. Swaps between two volunteers, with the organizer told, never asked, unless the role needs
    training.
11. Reminders by text and email, the day before and two hours before, in the group's name;
    volunteers choose which, and can turn either off.
12. An organizer can message everyone on one shift, or everyone in a role this week, from
    Lantern, without sharing phone numbers.

### The day itself

13. "Today": every shift of the day, who is expected, who has checked in, who is late, and what
    is still empty, readable on a phone held at a door.
14. Check-in by the volunteer from the reminder's link, or by the organizer with one tap per
    name.
15. Late by fifteen minutes: Lantern tells the organizer, not the volunteer.
16. A walk-in helper can be added on the spot with a name and a phone number, and is invited to
    the group afterwards.

### Hours and thanks

17. Hours counted from check-ins, never typed: by volunteer, by role and by month.
18. A yearly summary for the board and grant reports, downloadable as a spreadsheet, with no
    names unless the organizer asks for them.
19. A volunteer sees their own hours and can share a "thank you" card the group made.
20. Milestones the organizer chooses (ten shifts, a hundred hours) send a thank-you in the
    group's words, never Lantern's.

### Safety and privacy

21. Volunteers' phone numbers and emails are seen by organizers only, never by other
    volunteers.
22. Groups that work with children can mark a role as needing a background check, with the date
    it was done; Lantern stores the date, never the document.
23. A volunteer can leave a group and have their details removed, keeping only anonymous hours.
24. Every change to a shift, a role or a person's details is recorded with who made it and when.
25. Works in English and Spanish from the first release, chosen by each volunteer.

### Organizers together

The groups we spoke to rarely have one organizer. Usually there are two or three, each looking
after a day, a place or a role, and they hand the week to each other in the group chat. Lantern has
to make that hand-over easy, without a manager's view nobody asked for.

26. Several organizers per group, each able to take a day, a place or a role as theirs. A
    organizer sees everything, and is told only about what is theirs.
27. Notes on a shift that only organizers see ("the van key is with Ana", "the side door
    sticks"), carried over when the week is copied.
28. A hand-over line on the week: what the next organizer needs to know, shown at the top until
    they mark it read.
29. A quiet hours setting for the group: no reminders, offers or messages between 9 p.m. and 7
    a.m., except for a shift starting within three hours.
30. An organizer who steps down hands their days to another in one step; nothing is lost and
    nobody is asked to re-confirm.

### Messages that people read

Volunteers ignore messages that look automatic. Every message Lantern sends must read as if the
organizer wrote it, be short enough to read on a lock screen, and carry one link that does the
one thing the message is about.

31. Each message type (a reminder, an offer, a change, a thank-you) has the group's own words,
    with sensible defaults the organizer can change once, in plain language, not templates with
    codes.
32. A message is never sent twice for the same thing, and a volunteer who already answered is
    never asked again.
33. An organizer sees what was sent to whom, and whether it arrived, for the last thirty days.
34. A reply to a text or an email goes to the organizer whose day it is, with the shift named
    at the top.

## Later

> Summary: Several sites
> Summary: Paid staff
> Summary: A training library

- Several sites under one organization, with an organizer per site and one report.
- Paid staff alongside volunteers, with their own shifts and no reminders at night.
- A training library: the short video or page a role needs, and who has seen it.
- Donations and memberships, through the group's own payment account.
- An app in the stores, once volunteers ask for one; the web link stays.
- Importing a group's existing spreadsheet of names and shifts in one step.
- Calendar sync both ways for organizers.

## The shape

> Summary: Two sides of one web app, opened from a link.

- **The volunteer's side:** a web app, phone first, opened from a link. No download.
- **The organizer's side:** the same app with the week, today, people and hours, comfortable on
  a laptop and usable on a phone at the door.
- **The group's admin:** roles, places, organizers, prices and the group's words for reminders
  and thanks.
- **Messages:** text and email in the group's name, from the platform's own messaging, with
  replies forwarded to the organizer.
- **Accounts and roles:** a group has organizers and volunteers; an organizer can be a
  volunteer too. Nobody sees another group's people.
- **Sign-in:** a code by text or email, for everyone. Organizers may add a passkey on their own
  devices; volunteers are never asked to.
- **Payments:** the group's subscription only, through the platform's payments; Lantern never
  touches a group's own donations or money.
- **Exports:** hours and people as a spreadsheet, for the group to keep; a group can take all of
  its data and leave at any time.

The volunteer's side is the part most people will ever see. It must open fast on a weak
connection, read well at a large text size, and never show a volunteer something they cannot do.
The organizer's side can be denser, but the week and today must each fit on one screen of a
laptop without scrolling sideways.

## The constraints

> Summary: Volunteers never pay, never need a password.

- Volunteers never pay, never see an ad, and never need a password.
- Setup in under ten minutes for a group of thirty: a name, three roles, a week of shifts and the
  link posted.
- Plain words a tired volunteer understands at a glance: "shift", "take", "drop", "swap", never
  "slot", "allocation" or "roster entry".
- Every screen a volunteer sees works on a five-year-old phone over a weak connection.
- People's details stay with the group: never sold, never shared, never used for anything but the
  group's own shifts.
- Accessible from the first release: large text, screen readers, and colours that never carry
  meaning alone.
- Text messages cost money; Lantern counts them, shows the group its month's number, and never
  sends a text where an email would do unless the volunteer chose texts.
- Quiet by default: no marketing messages to volunteers, ever, and no "we miss you" emails to
  organizers.
- Built so a group can leave: everything it put in comes back out as plain files, and leaving
  removes its people's details within thirty days.

## What good looks like

> Summary: Five moments that say it works.

- An organizer posts next week's shifts on a Sunday evening in five minutes, from last week's,
  and goes to bed.
- A volunteer takes Saturday's sort from the group chat's link while waiting for a bus, without
  creating an account.
- Saturday at 7 a.m. someone drops; by 8 a.m. a "maybe" volunteer has taken the shift and the
  organizer only read about it.
- At the door, the organizer sees two people late and one walk-in, and the shift still runs.
- The treasurer downloads the year's hours for the grant report in one click, by role and month.

## Not this time

> Summary: Payroll, fundraising, assigning shifts.

- Payroll, timesheets for paid staff, or anything that pays people.
- Fundraising, donations or memberships.
- Background checks themselves: Lantern stores the date a group did one, nothing more.
- Rota planning by algorithm: people choose their shifts; Lantern never assigns them.

## Open questions

- How far ahead can an organizer post shifts: a month, or a whole season?
- Do volunteers see who else is on their shift, or only how many?
`;
