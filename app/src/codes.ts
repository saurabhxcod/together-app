// Fixed shared codes (same for both people). These are NOT sent anywhere — they
// are static gate codes checked locally / by the backend. Deliberately simple
// per the owner's spec.
export const DELETE_CODE = '06072004';      // allow account deletion / uninstall
export const LOCATION_OFF_CODE = '000000';  // allow turning location off
export const GEOFENCE_RADIUS_M = 50;        // alert distance from the safe area
