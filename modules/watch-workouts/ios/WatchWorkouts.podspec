Pod::Spec.new do |s|
  s.name           = 'WatchWorkouts'
  s.version        = '1.0.0'
  s.summary        = 'Planned workouts in the Workout app on Apple Watch'
  s.license        = 'Apache-2.0'
  s.author         = 'Watt Mind'
  s.homepage       = 'https://coachwatts.com'
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { git: 'https://github.com/watt-mind/watts-mobile.git' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.frameworks     = 'HealthKit'
  # Needs iOS 17, and the app also runs on iOS 16.
  s.weak_frameworks = 'WorkoutKit'
  s.source_files   = '**/*.swift'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
end
