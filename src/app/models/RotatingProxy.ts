export interface RotatingProxy {
  filters?: RotatorFilters;
  id: number;
  name: string;
  instance_id?: string | null;
  instance_name?: string | null;
  instance_region?: string | null;
  protocol: string;
  listen_protocol?: string | null;
  transport_protocol?: string | null;
  listen_transport_protocol?: string | null;
  uptime_filter_type?: string | null;
  uptime_percentage?: number | null;
  alive_proxy_count: number;
  listen_port: number;
  auth_required: boolean;
  auth_username?: string | null;
  auth_password?: string | null;
  listen_host?: string | null;
  listen_address?: string | null;
  last_rotation_at?: string | null;
  last_served_proxy?: string | null;
  reputation_labels?: string[] | null;
  created_at: string;
}

export interface CreateRotatingProxy {
  filters?: RotatorFilters;
  name: string;
  instance_id: string;
  protocol: string;
  listen_protocol: string;
  transport_protocol: string;
  listen_transport_protocol: string;
  uptime_filter_type?: string | null;
  uptime_percentage?: number | null;
  auth_required: boolean;
  auth_username?: string | null;
  auth_password?: string | null;
  reputation_labels?: string[] | null;
}

export interface RotatingProxyInstance {
  id: string;
  name: string;
  region: string;
  port_start: number;
  port_end: number;
  used_ports: number;
  free_ports: number;
  total_ports: number;
}

export interface RotatingProxyNext {
  proxy_id: number;
  ip: string;
  port: number;
  username?: string | null;
  password?: string | null;
  has_auth: boolean;
  protocol: string;
}

export interface RotatorLocation {
  country: string;
  region?: string;
  city?: string;
}

export interface RotatorFilters {
  locations?: RotatorLocation[];
  isps?: string[];
  tag_ids?: number[];
  types?: string[];
  anonymity_levels?: string[];
  ports?: number[];
  has_auth?: boolean;
  max_response_time_ms?: number;
  max_check_age_minutes?: number;
  min_reputation_score?: number;
}
