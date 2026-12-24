/**
 * Words that reach the app as data (server values, stored settings) and are shown with
 * `tTerm()`. Each needs a translation; a word that isn't listed shows as it came.
 */
import { AI_PERSONAS } from '@/src/features/profile/mapProfile';
import {
  CONSISTENCY_METRICS,
  EVENT_SUBTYPES,
  PERFORMANCE_METRICS,
} from '@/src/features/goals/eventGoalWizardModel';

const MACROS = ['Calories', 'Carbs', 'Protein', 'Fat', 'carbs', 'protein', 'fat'];

const INTENSITIES = ['Recovery', 'Endurance', 'Tempo', 'Threshold', 'VO2Max', 'Anaerobic'];

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

/** After `humanizeWorkoutType`, and as titles in the session editor. */
const SPORTS = [
  'Ride',
  'Run',
  'Swim',
  'Walk',
  'Hike',
  'Rowing',
  'Yoga',
  'Workout',
  'Rest',
  'Triathlon',
  'Other',
  'Virtual ride',
  'Virtual Ride',
  'Virtual run',
  'Virtual Run',
  'Gravel ride',
  'Gravel Ride',
  'Mountain bike ride',
  'Mountain Bike Ride',
  'E bike ride',
  'Trail run',
  'Trail Run',
  'Open water swim',
  'Weight training',
  'Weight Training',
  'Nordic ski',
  'Alpine ski',
  'Stair stepper',
];

const MEALS = [
  'Breakfast',
  'Lunch',
  'Dinner',
  'Snack',
  'Snacks',
  'breakfast',
  'lunch',
  'dinner',
  'snack',
  'Pre Workout',
  'Intra Workout',
  'Post Workout',
  'Daily Base',
  'Transition',
];

/** The coach's tools that change something, as `humanizeToolName` writes them. */
const COACH_TOOLS = [
  'Create Planned Workout',
  'Update Planned Workout',
  'Reschedule Planned Workout',
  'Delete Planned Workout',
  'Recommend Workout',
  'Log Nutrition Meal',
  'Log Hydration Intake',
  'Patch Nutrition Items',
  'Delete Nutrition Item',
  'Delete Hydration',
  'Record Wellness Event',
  'Update Wellness Event',
  'Delete Wellness Event',
];

export const KNOWN_TERMS: string[] = [
  ...MACROS,
  ...INTENSITIES,
  ...MONTHS,
  ...SPORTS,
  ...MEALS,
  ...COACH_TOOLS,
  ...AI_PERSONAS,
  ...PERFORMANCE_METRICS,
  ...CONSISTENCY_METRICS,
  ...EVENT_SUBTYPES,
];
