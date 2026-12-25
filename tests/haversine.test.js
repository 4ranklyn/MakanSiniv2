import { haversine, DEFAULT_LOCATION, DISTANCE_THRESHOLDS } from '../src/utils/haversine.js';

console.log('--- Starting Frontend Haversine Tests ---');

// Test 1: Distance between identical points must be 0
const dZero = haversine(DEFAULT_LOCATION.lat, DEFAULT_LOCATION.lng, DEFAULT_LOCATION.lat, DEFAULT_LOCATION.lng);
if (dZero === 0) {
  console.log('Test 1 (Self Distance): PASS (dist = 0 km)');
} else {
  console.error(`Test 1 FAILED: Expected 0, got ${dZero}`);
  process.exit(1);
}

// Test 2: Distance Paris (48.8566, 2.3522) to London (51.5074, -0.1278) ~ 343.5 km
const dParisLondon = haversine(48.8566, 2.3522, 51.5074, -0.1278);
if (Math.abs(dParisLondon - 343.556) < 1.0) {
  console.log(`Test 2 (Paris-London Distance): PASS (dist = ${dParisLondon} km, expected ~344 km)`);
} else {
  console.error(`Test 2 FAILED: Expected ~344 km, got ${dParisLondon}`);
  process.exit(1);
}

// Test 3: Distance thresholds configuration check
if (DISTANCE_THRESHOLDS.WALK === 1.5 && DISTANCE_THRESHOLDS.RIDE === 5.0) {
  console.log('Test 3 (Thresholds Configuration): PASS');
} else {
  console.error('Test 3 FAILED: Invalid threshold values');
  process.exit(1);
}

console.log('--- All Frontend Utility Tests Passed! ---');
