/**
 * The questions of the apply form. This is the only place to change them:
 * the validation and the form are both built from this list.
 *
 * Full name, email and privacy consent are not listed here. Every application
 * needs them, so they are fixed fields in schema.ts.
 *
 * `id` is the key the answer is stored under. Never rename or reuse the id of a
 * question that people have already answered. Give a new question a new id.
 */
export type Question = {
  id: string
  label: string
  help?: string
  required: boolean
} & (
  | { type: 'shortText' | 'longText'; maxLength: number }
  | { type: 'choice'; options: readonly string[] }
)

// Placeholders until the team decides on the final questions.
export const questions: readonly Question[] = [
  {
    id: 'studyProgram',
    label: 'What do you study?',
    help: 'For example: B.Sc. Informatics, 3rd semester',
    type: 'shortText',
    required: true,
    maxLength: 150,
  },
  {
    id: 'motivation',
    label: 'Why do you want to join the organizing team?',
    type: 'longText',
    required: true,
    maxLength: 3000,
  },
]
