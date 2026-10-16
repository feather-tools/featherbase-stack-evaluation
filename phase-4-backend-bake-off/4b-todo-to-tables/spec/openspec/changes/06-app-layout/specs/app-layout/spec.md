# App layout

## Purpose

A project-management shell that shows where everything lives.

## ADDED Requirements

### Requirement: The app shell
The app MUST have a full-height sidebar on the left (the app name at its top, then My tasks, All tasks and Projects, listing every project with its number of open tasks) and, to its right, a top bar over the body only, holding my account button (a round avatar with my initials). Inside the body, from the top: my starred projects as tabs, then the current view's title with its filters, then the add box and the list.

#### Scenario: See the shell
- **WHEN** I sign in
- **THEN** the sidebar runs the full height with My tasks first, then All tasks, then Projects and each project with its open count; the top bar sits beside it, not over it; and the tabs sit at the top of the body

### Requirement: Account menu and theme
The account button MUST open a menu showing my email, a light/dark theme switch and Sign out. The theme MUST start light, switch instantly, and be remembered on this browser without a flash of the wrong theme on load.

#### Scenario: Switch to dark
- **WHEN** I open my account menu and switch to dark
- **THEN** the app turns dark at once, and stays dark when I reload or come back later on this browser

### Requirement: My tasks and All tasks
My tasks MUST show my personal tasks — those without a project. All tasks MUST show every task, each labelled with its project or "My tasks". A task added in My tasks or All tasks has no project; a task added while viewing a project goes into that project.

#### Scenario: Add a personal task
- **WHEN** I add "Book dentist" in My tasks
- **THEN** it has no project, shows in My tasks, and shows in All tasks labelled "My tasks"

#### Scenario: Add inside a project
- **WHEN** I add "Buy milk" while viewing "Errands"
- **THEN** it is in "Errands"

### Requirement: Projects page
Choosing Projects MUST show every project with its open and done counts, and a New project action. Choosing a project, there or in the sidebar, MUST show its tasks.

#### Scenario: Create a project
- **WHEN** I open Projects and choose New project, naming it "Garden"
- **THEN** "Garden" appears on the Projects page and in the sidebar

### Requirement: Star projects as tabs
The app MUST let me star and unstar a project; my starred projects, and only those, appear as tabs at the top of the body. Stars are mine alone and stay across sign-ins. Unstarring, or closing its tab, removes the tab without changing the project.

#### Scenario: Pin a project
- **WHEN** I star "Home"
- **THEN** a "Home" tab appears at the top of the body, and it's still there after I sign out and back in

#### Scenario: Someone else's stars
- **WHEN** Sam stars "Errands"
- **THEN** no "Errands" tab appears for me

### Requirement: Filters above every list
My tasks, All tasks and each project MUST show All, Open and Done filters with their counts above the list.

#### Scenario: Filter a project
- **WHEN** I choose Open in "Home"
- **THEN** I see only open tasks in "Home", and the counts are for "Home"

### Requirement: Priority at a glance
Each task MUST show its priority as a labelled badge — High with a flag, Normal, Low with a down arrow — distinguished by icon and word, not colour alone. Open high-priority tasks MUST stand out in the list. Choosing the badge MUST cycle the priority Low, Normal, High. Done tasks MUST look done.

#### Scenario: Change priority in one click
- **WHEN** I choose the "Normal" badge on "Buy milk"
- **THEN** it becomes "High", the task stands out, and the change is saved

### Requirement: Move tasks easily
The app MUST let me move a task to another project or to My tasks from its actions menu, by dragging it onto a project or My tasks in the sidebar, or by selecting several tasks and moving them together.

#### Scenario: Move by dragging
- **WHEN** I drag "Buy milk" onto "Home" in the sidebar
- **THEN** it is in "Home", with its title, priority and done state unchanged

#### Scenario: Move several
- **WHEN** I select "Buy milk" and "Renew passport" and move them to My tasks
- **THEN** both have no project

### Requirement: A calm task row
Each task row MUST show one checkbox — for done — styled as a round check. The control for selecting several tasks MUST appear only when I hover or focus a row, and stay visible on every row while any task is selected.

#### Scenario: Select several
- **WHEN** I hover a task and tick its selection box
- **THEN** selection boxes show on every row until I clear the selection, and otherwise only the done check shows

### Requirement: Task actions in one place
Each task's actions (rename, priority, move, delete) MUST be in its actions menu; double-clicking the title still renames it.

#### Scenario: Use the actions menu
- **WHEN** I open the actions menu on "Buy milk" and choose Delete
- **THEN** it is deleted

### Requirement: Works on a phone
On narrow screens the sidebar MUST fold into a menu button, and tabs MUST stay reachable.

#### Scenario: Phone width
- **WHEN** I use the app 390 pixels wide
- **THEN** a menu button opens the sidebar, and every view and action is reachable
