import ExpoModulesCore
import HealthKit
import WorkoutKit

// The shape of `GET /api/workouts/planned/watch`.

internal struct WatchGoalRecord: Record {
  @Field var type: String = "open"
  @Field var value: Double = 0
}

internal struct WatchTargetRecord: Record {
  @Field var metric: String = ""
  @Field var low: Double = 0
  @Field var high: Double = 0
}

internal struct WatchStepRecord: Record {
  @Field var purpose: String = "work"
  @Field var name: String?
  @Field var goal: WatchGoalRecord = WatchGoalRecord()
  @Field var targets: [WatchTargetRecord] = []
}

internal struct WatchBlockRecord: Record {
  @Field var iterations: Int = 1
  @Field var steps: [WatchStepRecord] = []
}

internal struct WatchWorkoutRecord: Record {
  @Field var id: String = ""
  @Field var date: String = ""
  @Field var title: String = ""
  @Field var activity: String = "other"
  @Field var openWater: Bool = false
  @Field var indoor: Bool = false
  @Field var goal: WatchGoalRecord = WatchGoalRecord()
  @Field var warmup: WatchStepRecord?
  @Field var blocks: [WatchBlockRecord] = []
  @Field var cooldown: WatchStepRecord?
}

/// WorkoutKit stops the app when it is given something it doesn't support, so everything is asked
/// first. A workout that can't be guided step by step becomes one with a single goal.
@available(iOS 17.0, *)
internal func makeWorkout(_ workout: WatchWorkoutRecord) -> WorkoutPlan.Workout {
  let activity = activityType(workout.activity)
  let location: HKWorkoutSessionLocationType =
    workout.indoor || (activity == .swimming && !workout.openWater) ? .indoor : .outdoor

  if let custom = makeCustomWorkout(workout, activity: activity, location: location) {
    return .custom(custom)
  }

  let supported = SingleGoalWorkout.supportsActivity(activity) ? activity : .other
  let goal = makeGoal(workout.goal)
  return .goal(
    SingleGoalWorkout(
      activity: supported,
      location: location,
      swimmingLocation: supported == .swimming ? (workout.openWater ? .openWater : .pool) : .unknown,
      goal: SingleGoalWorkout.supportsGoal(goal, activity: supported, location: location)
        ? goal : .open
    )
  )
}

@available(iOS 17.0, *)
private func makeCustomWorkout(
  _ workout: WatchWorkoutRecord,
  activity: HKWorkoutActivityType,
  location: HKWorkoutSessionLocationType
) -> CustomWorkout? {
  guard CustomWorkout.supportsActivity(activity) else { return nil }

  func makeStep(_ step: WatchStepRecord) -> WorkoutStep? {
    let goal = makeGoal(step.goal)
    guard CustomWorkout.supportsGoal(goal, activity: activity, location: location) else {
      return nil
    }
    let alert = step.targets.lazy.compactMap(makeAlert).first {
      CustomWorkout.supportsAlert($0, activity: activity, location: location)
    }
    if #available(iOS 18.0, *) {
      return WorkoutStep(goal: goal, alert: alert, displayName: step.name)
    }
    return WorkoutStep(goal: goal, alert: alert)
  }

  var blocks: [IntervalBlock] = []
  for block in workout.blocks where block.iterations > 0 && !block.steps.isEmpty {
    var steps: [IntervalStep] = []
    for step in block.steps {
      guard let made = makeStep(step) else { return nil }
      steps.append(IntervalStep(step.purpose == "recovery" ? .recovery : .work, step: made))
    }
    blocks.append(IntervalBlock(steps: steps, iterations: block.iterations))
  }
  guard !blocks.isEmpty else { return nil }

  let warmup = workout.warmup.map(makeStep)
  let cooldown = workout.cooldown.map(makeStep)
  // Set, but not possible on the watch
  if case .some(.none) = warmup { return nil }
  if case .some(.none) = cooldown { return nil }

  return CustomWorkout(
    activity: activity,
    location: location,
    displayName: workout.title,
    warmup: warmup ?? nil,
    blocks: blocks,
    cooldown: cooldown ?? nil
  )
}

@available(iOS 17.0, *)
private func makeGoal(_ goal: WatchGoalRecord) -> WorkoutGoal {
  guard goal.value > 0 else { return .open }
  switch goal.type {
  case "time": return .time(goal.value, .seconds)
  case "distance": return .distance(goal.value, .meters)
  default: return .open
  }
}

@available(iOS 17.0, *)
private func makeAlert(_ target: WatchTargetRecord) -> (any WorkoutAlert)? {
  guard target.low > 0, target.low < target.high else { return nil }
  let range = target.low...target.high
  switch target.metric {
  case "power": return PowerRangeAlert.power(range, unit: .watts)
  case "heartRate": return HeartRateRangeAlert.heartRate(range)
  case "speed": return SpeedRangeAlert.speed(range, unit: .metersPerSecond)
  case "cadence": return CadenceRangeAlert.cadence(range)
  default: return nil
  }
}

private func activityType(_ name: String) -> HKWorkoutActivityType {
  switch name {
  case "running": return .running
  case "cycling": return .cycling
  case "swimming": return .swimming
  case "walking": return .walking
  case "hiking": return .hiking
  case "strength": return .traditionalStrengthTraining
  case "yoga": return .yoga
  case "pilates": return .pilates
  default: return .other
  }
}
