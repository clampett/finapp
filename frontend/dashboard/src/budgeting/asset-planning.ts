// Tailored optional context to the asset category without limiting estimates to vehicles.
export const assetPlanningTypes = [
  { value: 'Vehicles', label: 'Vehicles', hint: 'Year, make/model, condition, mileage and region' },
  {
    value: 'Real Estate',
    label: 'Property and land',
    hint: 'City/region, property type, size, age, condition and valuation date; omit the street address',
  },
  {
    value: 'Electronics',
    label: 'Electronics and appliances',
    hint: 'Brand/model, age, capacity or specifications, condition and accessories',
  },
  {
    value: 'Valuables',
    label: 'Jewelry, watches and instruments',
    hint: 'Maker, materials, weight, age, condition and authentication details',
  },
  {
    value: 'Collectibles',
    label: 'Art, antiques and collectibles',
    hint: 'Creator or edition, year, condition, authenticity and provenance',
  },
  {
    value: 'Other',
    label: 'Furniture, equipment and other assets',
    hint: 'Item type, brand, age, dimensions or specifications, condition and location',
  },
];

export function assetPlanningPrompt(description: string, details: string, type: string) {
  return [type ? `Asset category: ${type}` : '', description.trim(), details.trim()]
    .filter(Boolean)
    .join('. ');
}
