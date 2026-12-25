import React from 'react';
import { useNavigation } from '@react-navigation/native';
import { MEAL_SLOT_LABELS } from '../types';
import { resetToMealPlan } from '../navigation/navigationRef';
import { hasDayNotes, type DayExtras } from '../utils/calendarExtras';
import { CalendarDayNotes, type DayNote } from './CalendarDayNotes';

/**
 * The day's "On this day" card: the trip you're on, the meals planned, whose
 * birthday it is and which project is due. Facts about the day the app knows on
 * its own rather than events on the calendar, so plain lines above the agenda.
 * A line with somewhere to go (a project, a person) opens it.
 *
 * The Day view passes `includeMeals: false`, since its band above the hours
 * (`DayBand`) already draws them. Draws nothing on a day with nothing to say;
 * where a row of it would be counted (a Schedule card), ask `hasDayNotes` first.
 */
export function CalendarDayExtras({ extras, includeMeals, onCard = false }: {
  extras: DayExtras | undefined;
  includeMeals: boolean;
  onCard?: boolean;
}) {
  const navigation = useNavigation<any>();
  if (!extras || !hasDayNotes(extras, includeMeals)) return null;
  const lines: DayNote[] = [
    ...extras.trips.map(t => ({
      key: `trip-${t.projectId}`,
      icon: 'airplane-outline' as const,
      text: `Away: ${t.name}`,
      onPress: () => navigation.navigate('ProjectDetail', { projectId: t.projectId }),
      label: `Away: ${t.name}. Opens the project.`,
    })),
    // A meal made from a recipe opens the recipe; one typed in by name has
    // nothing to open but its day on the meal plan.
    ...(includeMeals ? extras.meals : []).map(m => ({
      key: `meal-${m.id}`,
      icon: 'restaurant-outline' as const,
      text: `${MEAL_SLOT_LABELS[m.slot]}: ${m.title}`,
      onPress: m.recipeId
        ? () => navigation.navigate('RecipeDetail', { recipeId: m.recipeId! })
        : () => resetToMealPlan(m.date, null, null, true),
      label: `${MEAL_SLOT_LABELS[m.slot]}: ${m.title}. ${m.recipeId ? 'Opens the recipe.' : 'Opens the meal plan.'}`,
    })),
    ...extras.birthdays.map(b => ({
      key: `bday-${b.personId}`,
      icon: 'gift-outline' as const,
      text: b.title,
      onPress: () => navigation.navigate('PersonDetail', { personId: b.personId }),
      label: `${b.title}. Opens their page.`,
    })),
    ...extras.projectDeadlines.map(d => ({
      key: `deadline-${d.projectId}`,
      icon: 'flag-outline' as const,
      text: `${d.name} deadline`,
      onPress: () => navigation.navigate('ProjectDetail', { projectId: d.projectId }),
      label: `${d.name} deadline. Opens the project.`,
    })),
  ];
  return <CalendarDayNotes lines={lines} onCard={onCard} />;
}
