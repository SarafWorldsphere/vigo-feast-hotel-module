export interface RestaurantLocation {
  restaurant_id: string;
  name: string;
  latitude: number | null;
  longitude: number | null;
}

export interface RiderLocation {
  rider_id: number;
  latitude: number;
  longitude: number;
  recorded_at: string;
  location_source: string;
  tracking_event: string;
}

export interface RiderTrackingResponse {
  order_id: string;
  order_number: string | null;
  order_status: string;

  restaurant: RestaurantLocation;
  rider: RiderLocation | null;

  tracking_enabled: boolean;
  tracking_status: string;
  is_live: boolean;
  location_age_seconds: number | null;
  message: string | null;
}
