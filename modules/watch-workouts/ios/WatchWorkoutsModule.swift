import ExpoModulesCore
import WorkoutKit

/// Puts planned workouts into the Workout app on the paired Apple Watch. The plan of a workout has
/// the id of the planned workout, so that it can be found again.
public class WatchWorkoutsModule: Module {
  public func definition() -> ModuleDefinition {
    Name("WatchWorkouts")

    Function("isSupported") { () -> Bool in
      guard #available(iOS 17.0, *) else { return false }
      return WorkoutScheduler.isSupported
    }

    Function("maxScheduledWorkouts") { () -> Int in
      guard #available(iOS 17.0, *) else { return 0 }
      return WorkoutScheduler.maxAllowedScheduledWorkoutCount
    }

    AsyncFunction("getAuthorization") { () async -> String in
      guard #available(iOS 17.0, *) else { return "denied" }
      return authorizationName(await WorkoutScheduler.shared.authorizationState)
    }

    AsyncFunction("requestAuthorization") { () async -> String in
      guard #available(iOS 17.0, *) else { return "denied" }
      return authorizationName(await WorkoutScheduler.shared.requestAuthorization())
    }

    AsyncFunction("getScheduled") { () async -> [[String: Any]] in
      guard #available(iOS 17.0, *) else { return [] }
      return await WorkoutScheduler.shared.scheduledWorkouts.map { scheduled in
        [
          "id": scheduled.plan.id.uuidString.lowercased(),
          "date": dayString(scheduled.date),
          "complete": scheduled.complete
        ]
      }
    }

    /// Replaces the workout when it is already there.
    AsyncFunction("schedule") { (workout: WatchWorkoutRecord) async throws in
      guard #available(iOS 17.0, *) else { return }
      guard let id = UUID(uuidString: workout.id), let day = dayComponents(workout.date) else {
        throw InvalidWorkoutException()
      }
      let plan = WorkoutPlan(makeWorkout(workout), id: id)
      await removeScheduled(id: id)
      await WorkoutScheduler.shared.schedule(plan, at: day)
    }

    AsyncFunction("remove") { (id: String) async in
      guard #available(iOS 17.0, *), let id = UUID(uuidString: id) else { return }
      await removeScheduled(id: id)
    }

    AsyncFunction("removeAll") { () async in
      guard #available(iOS 17.0, *) else { return }
      await WorkoutScheduler.shared.removeAllWorkouts()
    }
  }
}

internal final class InvalidWorkoutException: Exception, @unchecked Sendable {
  override var reason: String {
    "The planned workout has no valid id or date"
  }
}

@available(iOS 17.0, *)
private func removeScheduled(id: UUID) async {
  for scheduled in await WorkoutScheduler.shared.scheduledWorkouts where scheduled.plan.id == id {
    await WorkoutScheduler.shared.remove(scheduled.plan, at: scheduled.date)
  }
}

@available(iOS 17.0, *)
private func authorizationName(_ state: WorkoutScheduler.AuthorizationState) -> String {
  switch state {
  case .authorized: return "authorized"
  case .notDetermined: return "notDetermined"
  default: return "denied"
  }
}

/// "2026-01-31" as a day without a time: a planned workout can be done at any hour.
private func dayComponents(_ day: String) -> DateComponents? {
  let parts = day.split(separator: "-").compactMap { Int($0) }
  guard parts.count == 3 else { return nil }
  // Without it, the year would be read in the calendar that is set on the phone.
  return DateComponents(
    calendar: Calendar(identifier: .gregorian), year: parts[0], month: parts[1], day: parts[2]
  )
}

private func dayString(_ date: DateComponents) -> String {
  String(format: "%04d-%02d-%02d", date.year ?? 0, date.month ?? 0, date.day ?? 0)
}
