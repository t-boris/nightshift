// What is read from the row of a computer, where the whole row would be too much.

/**
 * The agents of a `device` row with their skills by name only, as an SQL expression. A computer reports up to a hundred
 * skills for each agent, each with a description, about 20 KB in all. What is read every second must not carry them out
 * of the database: only the list that a person opens does (see `skills` in computers.mjs).
 */
export const agentsWithSkillNames = column => `(CASE WHEN jsonb_typeof(${column}) = 'array' THEN
  (SELECT coalesce(jsonb_agg(CASE WHEN jsonb_typeof(one.agent->'skills') = 'array'
     THEN one.agent || jsonb_build_object('skills', (SELECT coalesce(jsonb_agg(jsonb_build_object('name', s.skill->'name') ORDER BY s.n), '[]'::jsonb)
       FROM jsonb_array_elements(one.agent->'skills') WITH ORDINALITY AS s(skill, n)))
     ELSE one.agent END ORDER BY one.n), '[]'::jsonb)
   FROM jsonb_array_elements(${column}) WITH ORDINALITY AS one(agent, n))
  ELSE ${column} END)`
