import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../models/driver_models.dart';
import '../services/driver_api_service.dart';
import '../services/driver_socket_service.dart';

final driverApiProvider = Provider<DriverApiService>((ref) => DriverApiService());

// Profil du chauffeur connecté
class CurrentDriverProfileNotifier extends Notifier<DriverUserProfile?> {
  @override
  DriverUserProfile? build() {
    Future.microtask(() => refreshFromStorage());
    return null;
  }

  void setProfile(DriverUserProfile? profile) {
    state = profile;
  }

  Future<void> refreshFromStorage() async {
    final prof = await ref.read(driverApiProvider).getSavedDriverProfile();
    if (prof != null) {
      state = prof;
    }
  }
}

final currentDriverProfileProvider =
    NotifierProvider<CurrentDriverProfileNotifier, DriverUserProfile?>(() {
  return CurrentDriverProfileNotifier();
});

// État de disponibilité (En ligne / Hors ligne)
class DriverStatusNotifier extends Notifier<bool> {
  @override
  bool build() => false; // Hòs lig pa defò — chofè dwe aksyon pou pasé an lig

  void toggle() {
    state = !state;
    final driver = ref.read(currentDriverProfileProvider);
    if (driver != null) {
      ref.read(driverApiProvider).updateDriverOnlineStatus(driver.id, state);
    }
  }
}

final driverStatusProvider = NotifierProvider<DriverStatusNotifier, bool>(() {
  return DriverStatusNotifier();
});

// Lis tout misyon aktif chofè a genyen
class ActiveMissionsNotifier extends Notifier<List<Mission>> {
  @override
  List<Mission> build() => [];

  void setMissions(List<Mission> missions) {
    state = missions;
  }

  void upsertMission(Mission mission) {
    final idx = state.indexWhere((m) => m.orderId == mission.orderId);
    if (idx >= 0) {
      final copy = [...state];
      copy[idx] = mission;
      state = copy;
    } else {
      state = [mission, ...state];
    }
  }

  void removeMission(String orderId) {
    state = state.where((m) => m.orderId != orderId).toList();
  }
}

final activeMissionsProvider = NotifierProvider<ActiveMissionsNotifier, List<Mission>>(() {
  return ActiveMissionsNotifier();
});

// État de la mission active
class ActiveMissionNotifier extends Notifier<Mission?> {
  @override
  Mission? build() => null;

  void setMission(Mission? mission) {
    state = mission;
    if (mission != null) {
      ref.read(activeMissionsProvider.notifier).upsertMission(mission);
    }
  }

  Future<bool> progressMission() async {
    if (state == null) return false;
    final api = ref.read(driverApiProvider);
    final orderId = state!.orderId;

    if (state!.status == 'ASSIGNED' ||
        state!.status == 'DRIVER_ASSIGNED' ||
        state!.status == 'DRIVER_ARRIVING') {
      // 1. Notifier WebSocket backend an tan reyèl
      DriverSocketService().confirmPickup(orderId);
      // 2. Mete a jou nan Supabase & backend
      final ok = await api.confirmPickup(orderId);
      // 3. Mete a jou eta lokal imedyatman (prezève tout chan pake ak kowòdone yo)
      final updated = Mission(
        orderId: state!.orderId,
        orderNumber: state!.orderNumber,
        merchantName: state!.merchantName,
        merchantAddress: state!.merchantAddress,
        merchantType: state!.merchantType,
        pickupLatitude: state!.pickupLatitude,
        pickupLongitude: state!.pickupLongitude,
        customerName: state!.customerName,
        customerPhone: state!.customerPhone,
        customerAddress: state!.customerAddress,
        dropoffLatitude: state!.dropoffLatitude,
        dropoffLongitude: state!.dropoffLongitude,
        customerNote: state!.customerNote,
        customerLandmark: state!.customerLandmark,
        deliveryFee: state!.deliveryFee,
        totalOrderAmount: state!.totalOrderAmount,
        paymentMethod: state!.paymentMethod,
        status: 'PICKED_UP',
        distanceKm: state!.distanceKm,
        itemsDescription: state!.itemsDescription,
        items: state!.items,
        tipAmount: state!.tipAmount,
        category: state!.category,
        isPackage: state!.isPackage,
      );
      state = updated;
      ref.read(activeMissionsProvider.notifier).upsertMission(updated);
      return ok;
    } else if (state!.status == 'PICKED_UP' || state!.status == 'IN_TRANSIT') {
      // 1. Notifier WebSocket backend an tan reyèl
      DriverSocketService().confirmDelivery(orderId);
      // 2. Mete a jou nan Supabase & backend
      final ok = await api.confirmDelivery(orderId);
      // 3. Retire misyon ki fini an epi pase sou pwochen an si gen lòt kòmand aktif
      ref.read(activeMissionsProvider.notifier).removeMission(orderId);
      final remaining = ref.read(activeMissionsProvider);
      state = remaining.isNotEmpty ? remaining.first : null;
      return ok;
    }
    return false;
  }

  void clearMission() {
    if (state != null) {
      ref.read(activeMissionsProvider.notifier).removeMission(state!.orderId);
    }
    final remaining = ref.read(activeMissionsProvider);
    state = remaining.isNotEmpty ? remaining.first : null;
  }
}

final activeMissionProvider = NotifierProvider<ActiveMissionNotifier, Mission?>(() {
  return ActiveMissionNotifier();
});
