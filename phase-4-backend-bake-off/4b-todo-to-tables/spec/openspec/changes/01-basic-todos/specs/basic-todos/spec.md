# Todos

## Purpose

A simple shared todo list.

## ADDED Requirements

### Requirement: Add a todo
The app MUST let me add a todo by typing a title and choosing Add or pressing Enter. A title can't be blank: whitespace at either end is removed, and a title with nothing left isn't saved. The Add control is unavailable while the title field is blank. The list shows the newest todo first; renaming a todo or marking it done doesn't move it. The list is shared: changes made elsewhere appear when I reload.

#### Scenario: Add
- **WHEN** I type "Buy milk" and add it
- **THEN** "Buy milk" appears at the top of my list

#### Scenario: Blank title
- **WHEN** I try to add or rename a todo to a title of only spaces
- **THEN** nothing is saved, and a todo being renamed keeps its old title

#### Scenario: One add, one todo
- **WHEN** I press Enter twice quickly, or choose Add twice quickly, after typing "Buy milk"
- **THEN** exactly one "Buy milk" is added

#### Scenario: Add is unavailable while blank
- **WHEN** the new todo field is empty or holds only spaces
- **THEN** I can't choose Add, until I type a title

#### Scenario: Order stays put
- **WHEN** I rename or mark done a todo lower in the list
- **THEN** it stays where it was

### Requirement: Rename a todo
The app MUST let me change a todo's title, either with its Rename button or by double-clicking its title. Save or Enter saves the new title; Cancel or Escape leaves it unchanged. Save is unavailable while the title is blank.

#### Scenario: Rename with the button
- **WHEN** I choose Rename on "Buy milk", change it to "Buy bread" and save
- **THEN** the list shows "Buy bread" instead

#### Scenario: Cancel a rename
- **WHEN** I start renaming "Buy milk", type "Buy bread", then choose Cancel or press Escape
- **THEN** the list still shows "Buy milk"

#### Scenario: Rename by double-clicking
- **WHEN** I double-click the title "Buy milk", change it to "Buy bread" and save
- **THEN** the list shows "Buy bread" instead

### Requirement: Delete a todo
The app MUST let me remove a todo.

#### Scenario: Delete
- **WHEN** I delete "Buy bread"
- **THEN** it is gone from the list

### Requirement: Mark a todo done
The app MUST let me mark a todo done, and mark it not done again.

#### Scenario: Toggle done
- **WHEN** I mark "Buy milk" done
- **THEN** it shows as done, and I can mark it not done again

### Requirement: Filter the list
The app MUST let me show all todos, only open ones, or only done ones, and show how many todos each filter holds.

#### Scenario: Filter
- **WHEN** I choose "Done"
- **THEN** I see only the todos I've marked done

#### Scenario: Counts follow my changes
- **WHEN** I'm viewing "Done" with 2 done and 3 open todos, and I mark one not done
- **THEN** it leaves the view straight away, "Done" shows 1 and "Open" shows 4

### Requirement: Show an empty list clearly
The app MUST say so when there are no todos to show, in the whole list or in the current filter. While the list is loading it shows that it is loading, and if loading fails it says so; the empty message appears only when the list really is empty.

#### Scenario: No todos yet
- **WHEN** the list has no todos
- **THEN** I see a message that there are no todos yet

#### Scenario: Loading or failed, not empty
- **WHEN** the list is still loading, or can't be loaded
- **THEN** I see that it is loading, or that it couldn't be loaded, and never "No todos yet"

#### Scenario: Nothing done yet
- **WHEN** I choose "Done" and no todo is done
- **THEN** I see a message that there are no done todos, rather than a blank area

### Requirement: Keep my todos
My todos MUST still be there after I reload the page or the app restarts.

#### Scenario: Come back later
- **WHEN** I add, rename, delete or complete todos, then reload or restart the app
- **THEN** my list is exactly as I left it
