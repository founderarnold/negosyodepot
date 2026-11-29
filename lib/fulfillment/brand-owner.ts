export const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const keyPattern = /^[A-Za-z0-9._:-]{16,128}$/;
export const volumeBands = new Set(["pre_launch", "1_50", "51_200", "201_1000", "1001_5000", "5000_plus"]);
export const skuBands = new Set(["1_5", "6_20", "21_50", "51_200", "200_plus"]);
export const services = new Set(["receiving", "storage", "pick_pack", "labeling", "dispatch", "returns", "b2b_distribution", "cold_chain"]);
export const productCategories = new Set(["food_beverage", "beauty_wellness", "home_living", "fashion", "agriculture", "industrial", "other"]);

export const text = (value: unknown, maximum = 2000) => typeof value === "string" ? value.trim().slice(0, maximum) : "";
export const textList = (value: unknown, allowed?: Set<string>, maximum = 20) => Array.isArray(value)
  ? [...new Set(value.filter(item => typeof item === "string").map(item => item.trim()).filter(item => item && (!allowed || allowed.has(item))))].slice(0, maximum)
  : [];
export const completeBrandDraft = (capability: Record<string, unknown> | null, areas: unknown[]) => Boolean(
  capability
  && Array.isArray(capability.product_categories) && capability.product_categories.length
  && capability.sku_count_band
  && capability.monthly_order_volume_band
  && capability.target_order_volume_band
  && Array.isArray(capability.required_services) && capability.required_services.length
  && areas.length,
);
