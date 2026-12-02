export function loadItems(apiClient: { getItems: () => unknown; getCurrentUserId: () => string }) {
	apiClient.getItems();
	apiClient.getItems();
	return apiClient.getCurrentUserId();
}
