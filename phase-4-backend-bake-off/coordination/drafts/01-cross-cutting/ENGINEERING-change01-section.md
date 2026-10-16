## From the initial Todo application

Checked by review, not by tests. Anything observable lives in the `ui`,
`data-safety`, `security` and `operations` specs.

- Use what the framework and its official ecosystem provide before writing
  your own; record each capability as native or custom in FRAMEWORK-USAGE.md.
- Store data in PostgreSQL, reached only through the server, with
  parameterized queries.
- Create the schema with the framework's migration tool where it has one.
- Lock dependencies and commit the lockfile. Document the HTTP operations
  and database setup in the README.
- Keep credentials out of source and logs.
- Keep the implementation specific to the current product needs. Generic
  application extraction belongs to change 6.
