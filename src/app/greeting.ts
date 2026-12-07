// The greeting on the start page (M18-3), by the time of day.

export type Greeting = "home.morning" | "home.day" | "home.evening" | "home.night";

export function greetingFor(hour: number): Greeting {
  if (hour >= 5 && hour < 11) return "home.morning";
  if (hour >= 11 && hour < 18) return "home.day";
  if (hour >= 18 && hour < 23) return "home.evening";
  return "home.night";
}
