-- The SQL twin of src/shared/normalise.ts: lower case, every whitespace character removed.
-- Keep the character list identical to WHITESPACE in normalise.ts; test/normalise.test.ts
-- checks that both agree.
CREATE OR REPLACE FUNCTION fb_norm(v text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE STRICT AS $$
  SELECT lower(regexp_replace(v, E'[\\t\\n\\u000b\\f\\r \\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000\\ufeff]', '', 'g'))
$$;
