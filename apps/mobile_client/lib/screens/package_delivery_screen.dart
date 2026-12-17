// ignore_for_file: use_build_context_synchronously
import 'dart:math' as math;
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../providers/app_providers.dart';
import '../services/supabase_service.dart';

// ─── Konstant ─────────────────────────────────────────────────────────────────
const Color _kOrange = Color(0xFFFF6600);
const Color _kOrangeLight = Color(0xFFFFF7ED);
const Color _kCard = Colors.white;
const Color _kBg = Color(0xFFF8FAFC);
const Color _kBorder = Color(0xFFE2E8F0);
const Color _kText = Color(0xFF0F172A);
const Color _kSub = Color(0xFF64748B);
// _kServiceFee removed — dynamic via _serviceFee getter from _pricingConfig

// ─── Modèl Pake ───────────────────────────────────────────────────────────────
enum PackageSize {
  small('SMALL', 'Ti Pake', 'Papye, envelòp, kle, ti bwat', Icons.inventory_2_outlined, 0.0),
  medium('MEDIUM', 'Pake Mwayen', 'Rad, soulye, liv, sàk', Icons.shopping_bag_outlined, 75.0),
  fragile('FRAGILE', 'Objè Frajil', 'Vè, telefòn, elektronik, flè', Icons.local_florist_outlined, 150.0),
  large('LARGE', 'Gwo Pake / Kès', 'Aparèy, gwo bwat, machandiz', Icons.local_shipping_outlined, 225.0);

  const PackageSize(this.code, this.label, this.desc, this.icon, this.surcharge);
  final String code;
  final String label;
  final String desc;
  final IconData icon;
  final double surcharge;
}

// ─── Ekran Kreyasyon Pake ──────────────────────────────────────────────────────
class PackageDeliveryScreen extends ConsumerStatefulWidget {
  const PackageDeliveryScreen({super.key});

  @override
  ConsumerState<PackageDeliveryScreen> createState() => _PackageDeliveryScreenState();
}

class _PackageDeliveryScreenState extends ConsumerState<PackageDeliveryScreen>
    with SingleTickerProviderStateMixin {
  final _formKey = GlobalKey<FormState>();
  final _pickupCtrl = TextEditingController();
  final _senderNameCtrl = TextEditingController();
  final _senderPhoneCtrl = TextEditingController();
  final _dropoffCtrl = TextEditingController();
  final _recipientNameCtrl = TextEditingController();
  final _recipientPhoneCtrl = TextEditingController();
  final _descCtrl = TextEditingController();
  final _notesCtrl = TextEditingController();
  final _weightCtrl = TextEditingController();

  PackageSize _selectedSize = PackageSize.small;
  String _selectedPayment = 'CASH_ON_DELIVERY';
  String _payerRole = 'SENDER'; // SENDER | RECEIVER
  String _pickupTimeMode = 'NOW'; // NOW | SCHEDULED
  TimeOfDay _scheduledTime = const TimeOfDay(hour: 14, minute: 0);
  bool _isSubmitting = false;
  bool _showOptionalDetails = false;
  late AnimationController _fadeCtrl;
  late Animation<double> _fadeAnim;

  String _pickupZone = 'Sant Vil';
  String _dropoffZone = 'Sant Vil';

  // Dynamic pricing from admin config
  Map<String, dynamic>? _pricingConfig;
  Map<String, dynamic>? _zoneStreets;
  String? _pickupStreet;
  String? _dropoffStreet;

  Map<String, double> _zones = {
    'Sant Vil': 475.0,
    'Carénage / Moralès': 160.0,
    'Haut du Cap': 160.0,
    'Vertières': 160.0,
    'Vaudreuil': 200.0,
    'Petite-Anse / Cité Lescot': 220.0,
    'Madan Kolo': 250.0,
    'Bande du Nord': 300.0,
    'Labadie': 400.0,
  };

  final List<Map<String, dynamic>> _paymentMethods = [
    {'id': 'CASH_ON_DELIVERY', 'name': 'Kach nan men livrè a'},
    {'id': 'MONCASH', 'name': 'MonCash (Digicel)'},
    {'id': 'NATCASH', 'name': 'Natcash (Natcom)'},
  ];
  late final Future<Map<String, dynamic>?> _userFuture;

  double get _zoneFee {
    final pFee = _zones[_pickupZone] ?? 475.0;
    final dFee = _zones[_dropoffZone] ?? 475.0;
    return math.max(pFee, dFee);
  }

  String get _pricingMode =>
      (_pricingConfig?['pricing_mode'] as String?) ?? 'zone_flat';

  double get _perKmRate =>
      (_pricingConfig?['per_km_rate_htg'] as num?)?.toDouble() ?? 25.0;

  Map<String, dynamic>? _findStreetEntry(String zone, String? streetName) {
    if (streetName == null || streetName.isEmpty) return null;
    final zoneData = _zoneStreets?[zone] as Map<String, dynamic>?;
    final streets = zoneData?['streets'] as List?;
    if (streets == null) return null;
    for (final s in streets) {
      if (s is Map<String, dynamic> && s['name'] == streetName) return s;
    }
    return null;
  }

  double? get _distanceKm {
    if (_pickupStreet != null && _dropoffStreet != null) {
      final overrides = _pricingConfig?['distance_overrides'] as Map<String, dynamic>?;
      if (overrides != null) {
        final k1 = '$_pickupStreet|$_dropoffStreet';
        final k2 = '$_dropoffStreet|$_pickupStreet';
        if (overrides[k1] is num) return (overrides[k1] as num).toDouble();
        if (overrides[k2] is num) return (overrides[k2] as num).toDouble();
      }
    }
    final zDist = _pricingConfig?['zone_route_distances'] as Map<String, dynamic>?;
    if (zDist != null) {
      final zk1 = '$_pickupZone|$_dropoffZone';
      final zk2 = '$_dropoffZone|$_pickupZone';
      if (zDist[zk1] is num) return (zDist[zk1] as num).toDouble();
      if (zDist[zk2] is num) return (zDist[zk2] as num).toDouble();
    }
    if (_pickupStreet == null || _dropoffStreet == null) return null;
    final pEntry = _findStreetEntry(_pickupZone, _pickupStreet);
    final dEntry = _findStreetEntry(_dropoffZone, _dropoffStreet);
    if (pEntry == null || dEntry == null) return null;
    final lat1 = (pEntry['lat'] as num?)?.toDouble();
    final lng1 = (pEntry['lng'] as num?)?.toDouble();
    final lat2 = (dEntry['lat'] as num?)?.toDouble();
    final lng2 = (dEntry['lng'] as num?)?.toDouble();
    if (lat1 == null || lng1 == null || lat2 == null || lng2 == null) return null;
    const r = 6371.0;
    final dLat = (lat2 - lat1) * math.pi / 180.0;
    final dLng = (lng2 - lng1) * math.pi / 180.0;
    final a = math.sin(dLat / 2) * math.sin(dLat / 2) +
        math.cos(lat1 * math.pi / 180.0) *
            math.cos(lat2 * math.pi / 180.0) *
            math.sin(dLng / 2) *
            math.sin(dLng / 2);
    return r * 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a));
  }

  double? get _customRoutePrice {
    if (_pickupStreet != null && _dropoffStreet != null) {
      final custom = _pricingConfig?['custom_route_prices'] as Map<String, dynamic>?;
      if (custom != null) {
        final k1 = '$_pickupStreet|$_dropoffStreet';
        final k2 = '$_dropoffStreet|$_pickupStreet';
        if (custom[k1] is num) return (custom[k1] as num).toDouble();
        if (custom[k2] is num) return (custom[k2] as num).toDouble();
      }
    }
    final zPrices = _pricingConfig?['zone_route_prices'] as Map<String, dynamic>?;
    if (zPrices != null) {
      final zk1 = '$_pickupZone|$_dropoffZone';
      final zk2 = '$_dropoffZone|$_pickupZone';
      if (zPrices[zk1] is num) return (zPrices[zk1] as num).toDouble();
      if (zPrices[zk2] is num) return (zPrices[zk2] as num).toDouble();
    }
    return null;
  }

  double get _effectiveBaseFee {
    final custom = _customRoutePrice;
    if (custom != null) return custom;
    final km = _distanceKm;
    final isSameZone = _pickupZone == _dropoffZone;
    final minFee = (_pricingConfig?['min_delivery_fee_htg'] as num?)?.toDouble() ?? 150.0;

    if (_pricingMode == 'per_km') {
      if (km != null) return math.max(minFee, (km * _perKmRate).roundToDouble());
      return isSameZone ? math.max(minFee, (_zoneFee * 0.65).roundToDouble()) : _zoneFee;
    }
    if (_pricingMode == 'zone_plus_km') {
      final base = isSameZone ? math.max(minFee, (_zoneFee * 0.65).roundToDouble()) : _zoneFee;
      return base + (km != null ? (km * _perKmRate).roundToDouble() : 0.0);
    }
    // zone_flat: menm zòn pi abòdab, chanje zòn ajoute km anplis > 2km
    if (isSameZone) {
      if (km != null) {
        return math.max(minFee, math.min(_zoneFee, (minFee + km * _perKmRate).roundToDouble()));
      }
      return math.max(minFee, (_zoneFee * 0.65).roundToDouble());
    }
    final extraKm = (km != null && km > 2) ? ((km - 2) * _perKmRate).roundToDouble() : 0.0;
    return _zoneFee + extraKm;
  }

  double get _serviceFee =>
      (_pricingConfig?['service_fee_htg'] as num?)?.toDouble() ?? 50.0;

  double _getSizeSurcharge(PackageSize size) {
    final surcharges = _pricingConfig?['size_surcharges'] as Map<String, dynamic>?;
    return (surcharges?[size.code] as num?)?.toDouble() ?? size.surcharge;
  }

  double get _totalFee => _effectiveBaseFee + _getSizeSurcharge(_selectedSize) + _serviceFee;

  @override
  void initState() {
    super.initState();
    _userFuture = SupabaseService().getCurrentUser();
    _fadeCtrl = AnimationController(vsync: this, duration: const Duration(milliseconds: 500));
    _fadeAnim = CurvedAnimation(parent: _fadeCtrl, curve: Curves.easeOut);
    _fadeCtrl.forward();
    _loadInitialData();
  }

  Future<void> _loadInitialData() async {
    try {
      final zonesFuture = ref.read(deliveryZonesProvider.future);
      final userFuture = SupabaseService().getCurrentUser();
      final pricingFuture = SupabaseService().getPackagePricingConfig();
      final streetsFuture = SupabaseService().getPackageZoneStreets();

      final dynZones = await zonesFuture;
      final user = await userFuture;
      final pricing = await pricingFuture;
      final streets = await streetsFuture;

      if (!mounted) return;
      setState(() {
        // Load dynamic pricing config
        _pricingConfig = pricing;
        final configZoneFees = pricing['zone_base_fees'] as Map<String, dynamic>?;
        if (configZoneFees != null && configZoneFees.isNotEmpty) {
          _zones = configZoneFees.map((k, v) => MapEntry(k, (v as num).toDouble()));
        } else if (dynZones.isNotEmpty) {
          final merged = Map<String, double>.from(_zones);
          for (final entry in dynZones.entries) {
            merged[entry.key] = entry.value;
          }
          _zones = merged;
        }
        // Load zone streets
        _zoneStreets = streets.isNotEmpty ? streets : null;
        // Set initial zones
        if (!_zones.containsKey(_pickupZone)) _pickupZone = _zones.keys.first;
        if (!_zones.containsKey(_dropoffZone)) _dropoffZone = _zones.keys.first;
        // Pre-fill user info
        if (user != null) {
          final name = '${user['firstName'] ?? ''} ${user['lastName'] ?? ''}'.trim();
          final phone = (user['phoneNumber'] ?? user['phone'] ?? '').toString();
          if (_senderNameCtrl.text.isEmpty && name.isNotEmpty) {
            _senderNameCtrl.text = name;
          }
          if (_senderPhoneCtrl.text.isEmpty && phone.isNotEmpty) {
            _senderPhoneCtrl.text = phone;
          }
        }
      });
    } catch (_) {}
  }

  @override
  void dispose() {
    _pickupCtrl.dispose();
    _senderNameCtrl.dispose();
    _senderPhoneCtrl.dispose();
    _dropoffCtrl.dispose();
    _recipientNameCtrl.dispose();
    _recipientPhoneCtrl.dispose();
    _descCtrl.dispose();
    _notesCtrl.dispose();
    _weightCtrl.dispose();
    _fadeCtrl.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (!_formKey.currentState!.validate()) return;
    HapticFeedback.mediumImpact();
    setState(() => _isSubmitting = true);

    // ─── Auth Gate: must be logged in to finalize package ───
    final currentUser = await SupabaseService().getCurrentUser();
    if (currentUser == null) {
      setState(() => _isSubmitting = false);
      if (!mounted) return;
      showDialog(
        context: context,
        builder: (ctx) => AlertDialog(
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
          title: const Text('Koneksyon Obligatwa', style: TextStyle(fontWeight: FontWeight.bold)),
          content: const Text(
            'Ou dwe konekte oswa enskri anvan ou ka voye yon pake. Konekte kounye a ou kreye yon kont.',
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.of(ctx).pop(),
              child: const Text('Anile'),
            ),
            ElevatedButton(
              style: ElevatedButton.styleFrom(
                backgroundColor: _kOrange,
                foregroundColor: Colors.white,
              ),
              onPressed: () {
                Navigator.of(ctx).pop();
                context.push('/auth');
              },
              child: const Text('Konekte / Enskri'),
            ),
          ],
        ),
      );
      return;
    }

    try {
      final descText = _descCtrl.text.trim().isNotEmpty
          ? '${_selectedSize.label} — ${_descCtrl.text.trim()}'
          : _selectedSize.label;

      final pickupAddr = _pickupStreet != null
          ? '$_pickupZone • $_pickupStreet${_pickupCtrl.text.trim().isNotEmpty ? ", ${_pickupCtrl.text.trim()}" : ""}'
          : '$_pickupZone • ${_pickupCtrl.text.trim()}';
      final dropoffAddr = _dropoffStreet != null
          ? '$_dropoffZone • $_dropoffStreet${_dropoffCtrl.text.trim().isNotEmpty ? ", ${_dropoffCtrl.text.trim()}" : ""}'
          : '$_dropoffZone • ${_dropoffCtrl.text.trim()}';

      final pin = (1000 + math.Random().nextInt(9000)).toString();
      final rawNote = _notesCtrl.text.trim();
      final payerTag = _payerRole == 'RECEIVER' ? '[PEYE:DESTINATE]' : '[PEYE:EKSPEDITE]';
      final timeLabel = _pickupTimeMode == 'NOW'
          ? 'Kounye a (30-60 min)'
          : 'Jodi a a ${_scheduledTime.hour.toString().padLeft(2, '0')}:${_scheduledTime.minute.toString().padLeft(2, '0')}';
      final histTag = '[HIST:PENDING@${DateTime.now().toUtc().toIso8601String()}]';
      final fullNotes = [
        if (rawNote.isNotEmpty) rawNote,
        '[PIN:$pin]',
        payerTag,
        '[LE:$timeLabel]',
        histTag,
      ].join('\n');

      final result = await SupabaseService().createPackageDelivery(
        pickupAddress: pickupAddr,
        dropoffAddress: dropoffAddr,
        pickupContactName: _senderNameCtrl.text.trim(),
        pickupContactPhone: _senderPhoneCtrl.text.trim(),
        recipientName: _recipientNameCtrl.text.trim(),
        recipientPhone: _recipientPhoneCtrl.text.trim(),
        packageSize: _selectedSize.code,
        packageDescription: descText,
        estimatedWeight: _weightCtrl.text.trim().isEmpty ? null : _weightCtrl.text.trim(),
        deliveryFee: _effectiveBaseFee + _getSizeSurcharge(_selectedSize),
        serviceFee: _serviceFee,
        paymentMethod: _selectedPayment,
        notes: fullNotes,
        pickupZone: _pickupZone,
        dropoffZone: _dropoffZone,
      );

      ref.invalidate(myPackagesProvider);

      if (!mounted) return;
      HapticFeedback.heavyImpact();

      showDialog(
        context: context,
        barrierDismissible: false,
        builder: (dialogCtx) => _SuccessDialog(
          orderNumber: result?['order_number']?.toString() ?? 'DLH-PKG',
          fee: _totalFee,
          onTrack: () {
            Navigator.of(dialogCtx).pop();
            if (result?['id'] != null) {
              context.pushReplacement('/package-tracking/${result!['id']}');
            } else {
              context.go('/orders');
            }
          },
          onHome: () {
            Navigator.of(dialogCtx).pop();
            context.go('/');
          },
        ),
      );
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text('Erè pandan voye pake a: $e'),
          backgroundColor: Colors.red,
        ),
      );
    } finally {
      if (mounted) setState(() => _isSubmitting = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final savedLoc = ref.read(deliveryLocationProvider);

    return Scaffold(
      backgroundColor: _kBg,
      appBar: _buildAppBar(),
      body: FadeTransition(
        opacity: _fadeAnim,
        child: Form(
          key: _formKey,
          child: ListView(
            padding: const EdgeInsets.fromLTRB(16, 14, 16, 40),
            children: [
              // ─── Auth Banner (shown when not logged in) ───────────
              _buildAuthBanner(),

              // 1. RAMASAJ (PICKUP)
              _buildStepCard(
                step: '1',
                title: 'Ramasaj (Ekspeditè)',
                trailing: savedLoc.address.isNotEmpty
                    ? TextButton.icon(
                        onPressed: () => setState(() => _pickupCtrl.text = savedLoc.address),
                        style: TextButton.styleFrom(
                          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                          minimumSize: Size.zero,
                          tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                        ),
                        icon: const Icon(Icons.my_location_rounded, size: 14, color: _kOrange),
                        label: const Text('Adrès mwen', style: TextStyle(fontSize: 11, fontWeight: FontWeight.w700, color: _kOrange)),
                      )
                    : null,
                children: [
                  _buildZoneSelector(
                    label: 'Zòn Ramasaj',
                    value: _pickupZone,
                    onChanged: (v) => setState(() { _pickupZone = v; _pickupStreet = null; }),
                  ),
                  _buildZoneComparisonChips(),
                  const SizedBox(height: 8),
                  _buildStreetSelector(
                    zone: _pickupZone,
                    selectedStreet: _pickupStreet,
                    isPickup: true,
                  ),
                  const SizedBox(height: 10),
                  _buildAddressField(
                    controller: _pickupCtrl,
                    hint: 'Egz: Devan Kay Jòj, Prè legliz...',
                    label: 'Detay adrès (opsyonèl)',
                    icon: Icons.location_on_rounded,
                    iconColor: _kOrange,
                    required: false,
                  ),
                  const SizedBox(height: 10),
                  Row(
                    children: [
                      Expanded(
                        child: _buildTextField(
                          controller: _senderNameCtrl,
                          label: 'Non ou',
                          hint: 'Jean Baptiste',
                          icon: Icons.person_outline_rounded,
                          required: false,
                        ),
                      ),
                      const SizedBox(width: 10),
                      Expanded(
                        child: _buildTextField(
                          controller: _senderPhoneCtrl,
                          label: 'Telefòn ou *',
                          hint: '509-xxxx-xxxx',
                          icon: Icons.call_rounded,
                          keyboardType: TextInputType.phone,
                          required: true,
                          validator: (v) => (v == null || v.trim().isEmpty) ? 'Telefòn ou obligatwa' : null,
                        ),
                      ),
                    ],
                  ),
                ],
              ),

              const SizedBox(height: 14),

              // 2. DESTINASYON (DROPOFF)
              _buildStepCard(
                step: '2',
                title: 'Destinasyon (Destinatè)',
                children: [
                  _buildZoneSelector(
                    label: 'Zòn Livrezon',
                    value: _dropoffZone,
                    onChanged: (v) => setState(() { _dropoffZone = v; _dropoffStreet = null; }),
                  ),
                  const SizedBox(height: 8),
                  _buildStreetSelector(
                    zone: _dropoffZone,
                    selectedStreet: _dropoffStreet,
                    isPickup: false,
                  ),
                  const SizedBox(height: 10),
                  _buildAddressField(
                    controller: _dropoffCtrl,
                    hint: 'Egz: Prè Legliz, Kay koulè ble...',
                    label: 'Detay adrès (opsyonèl)',
                    icon: Icons.flag_rounded,
                    iconColor: _kText,
                    required: false,
                  ),
                  const SizedBox(height: 10),
                  Row(
                    children: [
                      Expanded(
                        child: _buildTextField(
                          controller: _recipientNameCtrl,
                          label: 'Non Destinatè',
                          hint: 'Marie Joseph',
                          icon: Icons.person_rounded,
                          required: false,
                        ),
                      ),
                      const SizedBox(width: 10),
                      Expanded(
                        child: _buildTextField(
                          controller: _recipientPhoneCtrl,
                          label: 'Telefòn *',
                          hint: '509-3344-5566',
                          icon: Icons.phone_rounded,
                          keyboardType: TextInputType.phone,
                          required: true,
                          validator: (v) => (v == null || v.trim().isEmpty) ? 'Telefòn obligatwa' : null,
                        ),
                      ),
                    ],
                  ),
                ],
              ),

              const SizedBox(height: 14),

              // 3. KALITE PAKE & PEMAN
              _buildStepCard(
                step: '3',
                title: 'Pake, Lè & Peman',
                children: [
                  _buildSizeSelector(),
                  const SizedBox(height: 12),
                  _buildTextField(
                    controller: _descCtrl,
                    label: 'Sa ki nan pake a (opsyonèl)',
                    hint: 'Egz: Dokiman, soulye, bwat manje...',
                    icon: Icons.description_outlined,
                    required: false,
                  ),
                  const SizedBox(height: 14),
                  _buildPaymentSelector(),
                  const SizedBox(height: 10),
                  InkWell(
                    borderRadius: BorderRadius.circular(8),
                    onTap: () => setState(() => _showOptionalDetails = !_showOptionalDetails),
                    child: Padding(
                      padding: const EdgeInsets.symmetric(vertical: 6),
                      child: Row(
                        children: [
                          Icon(
                            _showOptionalDetails ? Icons.remove_circle_outline_rounded : Icons.add_circle_outline_rounded,
                            size: 16,
                            color: _kOrange,
                          ),
                          const SizedBox(width: 6),
                          Text(
                            _showOptionalDetails ? 'Kache pwa ak nòt' : 'Ajoute pwa oswa nòt pou livrè a (opsyonèl)',
                            style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: _kOrange),
                          ),
                        ],
                      ),
                    ),
                  ),
                  if (_showOptionalDetails) ...[
                    const SizedBox(height: 8),
                    _buildTextField(
                      controller: _weightCtrl,
                      label: 'Estimasyon pwa (opsyonèl)',
                      hint: 'Egz: 2 kg, 5 lbs',
                      icon: Icons.scale_rounded,
                      required: false,
                    ),
                    const SizedBox(height: 10),
                    _buildTextField(
                      controller: _notesCtrl,
                      label: 'Nòt pou livrè a (opsyonèl)',
                      hint: 'Egz: Rele mwen avan ou rive...',
                      icon: Icons.sticky_note_2_rounded,
                      required: false,
                      maxLines: 2,
                    ),
                  ],
                ],
              ),

              const SizedBox(height: 16),
              _buildPriceSummary(),
              const SizedBox(height: 16),
              _buildSubmitButton(),
            ],
          ),
        ),
      ),
    );
  }

  // ─── Auth Banner ──────────────────────────────────────────────────────────
  Widget _buildAuthBanner() {
    return FutureBuilder<Map<String, dynamic>?>(
      future: _userFuture,
      builder: (ctx, snap) {
        if (snap.connectionState != ConnectionState.done) return const SizedBox.shrink();
        if (snap.data != null) return const SizedBox.shrink(); // already logged in
        return Container(
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
          decoration: BoxDecoration(
            color: const Color(0xFFFFF3EB),
            borderRadius: BorderRadius.circular(10),
            border: Border.all(color: _kOrange.withValues(alpha: 0.4)),
          ),
          child: Row(
            children: [
              const Icon(Icons.info_outline_rounded, color: _kOrange, size: 18),
              const SizedBox(width: 8),
              const Expanded(
                child: Text(
                  'Konekte pou ou ka voye pake a. Ou ka ranpli fòm nan anvan.',
                  style: TextStyle(color: Color(0xFF92400E), fontSize: 12.5),
                ),
              ),
              TextButton(
                onPressed: () => context.push('/auth'),
                style: TextButton.styleFrom(
                  padding: EdgeInsets.zero,
                  minimumSize: const Size(60, 28),
                ),
                child: const Text(
                  'Konekte',
                  style: TextStyle(color: _kOrange, fontWeight: FontWeight.bold, fontSize: 12),
                ),
              ),
            ],
          ),
        );
      },
    );
  }

  // ─── Street Selector (Autocomplete) ──────────────────────────────────────
  Widget _buildStreetSelector({
    required String zone,
    required String? selectedStreet,
    required bool isPickup,
  }) {
    final zoneData = _zoneStreets?[zone] as Map<String, dynamic>?;
    final streetList = (zoneData?['streets'] as List?)
        ?.map((s) => (s as Map<String, dynamic>)['name'] as String)
        .toList() ?? [];

    if (streetList.isEmpty) return const SizedBox.shrink();

    return Autocomplete<String>(
      initialValue: TextEditingValue(text: selectedStreet ?? ''),
      optionsBuilder: (textEditingValue) {
        if (textEditingValue.text.isEmpty) return streetList;
        return streetList.where(
          (s) => s.toLowerCase().contains(textEditingValue.text.toLowerCase()),
        );
      },
      onSelected: (val) => setState(() {
        if (isPickup) {
          _pickupStreet = val;
        } else {
          _dropoffStreet = val;
        }
      }),
      fieldViewBuilder: (ctx, ctrl, focusNode, onSubmit) => TextFormField(
        controller: ctrl,
        focusNode: focusNode,
        onFieldSubmitted: (_) => onSubmit(),
        decoration: InputDecoration(
          labelText: isPickup ? 'Ri / Katye pou ramase (opsyonèl)' : 'Ri / Katye destinasyon (opsyonèl)',
          hintText: 'Egz: Rue 20 A, Moralès, Jalousie...',
          prefixIcon: const Icon(Icons.search_rounded, color: _kOrange, size: 18),
          filled: true,
          fillColor: _kCard,
          border: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: const BorderSide(color: _kBorder)),
          enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: const BorderSide(color: _kBorder)),
          focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: const BorderSide(color: _kOrange, width: 1.5)),
          contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
        ),
      ),
      optionsViewBuilder: (ctx, onSelected, options) => Align(
        alignment: Alignment.topLeft,
        child: Material(
          elevation: 4,
          borderRadius: BorderRadius.circular(10),
          child: ConstrainedBox(
            constraints: BoxConstraints(
              maxHeight: 200,
              maxWidth: MediaQuery.of(ctx).size.width - 32,
            ),
            child: ListView.builder(
              shrinkWrap: true,
              itemCount: options.length,
              itemBuilder: (ctx, i) {
                final opt = options.elementAt(i);
                return ListTile(
                  dense: true,
                  leading: const Icon(Icons.location_on_outlined, size: 16, color: _kOrange),
                  title: Text(opt, style: const TextStyle(fontSize: 13)),
                  onTap: () => onSelected(opt),
                );
              },
            ),
          ),
        ),
      ),
    );
  }

  PreferredSizeWidget _buildAppBar() {
    return AppBar(
      backgroundColor: _kOrange,
      foregroundColor: Colors.white,
      elevation: 0,
      title: const Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text('Voye yon Pake', style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800)),
          Text('Kourye rapid · Cap-Haïtien', style: TextStyle(fontSize: 11, fontWeight: FontWeight.w400)),
        ],
      ),
      leading: IconButton(
        icon: const Icon(Icons.arrow_back_ios_new_rounded),
        onPressed: () => context.canPop() ? context.pop() : context.go('/'),
      ),
      actions: [
        TextButton.icon(
          onPressed: () => context.go('/orders'),
          icon: const Icon(Icons.inventory_2_outlined, color: Colors.white, size: 18),
          label: const Text('Pake m', style: TextStyle(color: Colors.white, fontWeight: FontWeight.w700, fontSize: 12)),
        ),
      ],
    );
  }

  Widget _buildStepCard({
    required String step,
    required String title,
    Widget? trailing,
    required List<Widget> children,
  }) {
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: _kCard,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: _kBorder),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Container(
                width: 24,
                height: 24,
                alignment: Alignment.center,
                decoration: BoxDecoration(
                  color: step == '1' ? _kOrangeLight : const Color(0xFFF1F5F9),
                  borderRadius: BorderRadius.circular(7),
                  border: Border.all(color: step == '1' ? const Color(0xFFFDBA74) : const Color(0xFFCBD5E1)),
                ),
                child: Text(
                  step,
                  style: TextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.w800,
                    color: step == '1' ? _kOrange : _kText,
                  ),
                ),
              ),
              const SizedBox(width: 9),
              Expanded(
                child: Text(
                  title,
                  style: const TextStyle(fontSize: 14.5, fontWeight: FontWeight.w800, color: _kText),
                ),
              ),
              if (trailing != null) trailing,
            ],
          ),
          const Divider(height: 20, color: Color(0xFFF1F5F9)),
          ...children,
        ],
      ),
    );
  }

  Future<void> _openZoneSearchSheet({
    required String title,
    required String currentValue,
    required ValueChanged<String> onSelected,
  }) async {
    String query = '';
    final allZones = _zones.keys.toList();
    await showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.white,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(18)),
      ),
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setSheetState) {
          final q = query.trim().toLowerCase();
          final matches = allZones.where((z) => q.isEmpty || z.toLowerCase().contains(q)).toList();
          return DraggableScrollableSheet(
            expand: false,
            initialChildSize: 0.65,
            maxChildSize: 0.88,
            builder: (ctx, scrollCtrl) => Padding(
              padding: EdgeInsets.fromLTRB(16, 16, 16, MediaQuery.of(ctx).viewInsets.bottom + 16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(title, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800, color: _kText)),
                  const SizedBox(height: 10),
                  TextField(
                    autofocus: true,
                    onChanged: (val) => setSheetState(() => query = val),
                    decoration: InputDecoration(
                      hintText: 'Kòmanse ekri komin oswa zòn ou...',
                      prefixIcon: const Icon(Icons.search_rounded),
                      filled: true,
                      fillColor: const Color(0xFFF8FAFC),
                      border: OutlineInputBorder(
                        borderRadius: BorderRadius.circular(10),
                        borderSide: const BorderSide(color: _kBorder),
                      ),
                      contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                    ),
                  ),
                  const SizedBox(height: 10),
                  Expanded(
                    child: ListView.separated(
                      controller: scrollCtrl,
                      itemCount: matches.length,
                      separatorBuilder: (_, __) => const Divider(height: 1, color: _kBorder),
                      itemBuilder: (ctx, i) {
                        final zName = matches[i];
                        final isSel = zName == currentValue;
                        return ListTile(
                          dense: true,
                          title: Text(
                            zName,
                            style: TextStyle(
                              fontWeight: isSel ? FontWeight.w800 : FontWeight.w600,
                              color: _kText,
                            ),
                          ),
                          trailing: isSel ? const Icon(Icons.check_rounded, color: _kOrange) : null,
                          onTap: () {
                            onSelected(zName);
                            Navigator.pop(ctx);
                          },
                        );
                      },
                    ),
                  ),
                ],
              ),
            ),
          );
        },
      ),
    );
  }

  Widget _buildZoneSelector({
    required String label,
    required String value,
    required ValueChanged<String> onChanged,
  }) {
    final displayVal = _zones.containsKey(value) ? value : (_zones.keys.isNotEmpty ? _zones.keys.first : value);
    return GestureDetector(
      onTap: () => _openZoneSearchSheet(
        title: label,
        currentValue: displayVal,
        onSelected: onChanged,
      ),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
        decoration: BoxDecoration(
          color: _kCard,
          borderRadius: BorderRadius.circular(12),
          border: Border.all(color: _kBorder),
        ),
        child: Row(
          children: [
            const Icon(Icons.location_city_rounded, size: 18, color: _kSub),
            const SizedBox(width: 10),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(label, style: const TextStyle(fontSize: 11, color: _kSub, fontWeight: FontWeight.w600)),
                  const SizedBox(height: 2),
                  Text(
                    displayVal,
                    style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w700, color: _kText),
                    overflow: TextOverflow.ellipsis,
                  ),
                ],
              ),
            ),
            const Icon(Icons.search_rounded, color: _kSub, size: 18),
          ],
        ),
      ),
    );
  }

  Widget _buildAddressField({
    required TextEditingController controller,
    required String hint,
    required String label,
    required IconData icon,
    required Color iconColor,
    bool required = true,
  }) {
    return TextFormField(
      controller: controller,
      maxLines: 2,
      validator: required ? (v) => (v == null || v.trim().isEmpty) ? '$label obligatwa' : null : null,
      decoration: InputDecoration(
        labelText: label,
        hintText: hint,
        hintStyle: const TextStyle(fontSize: 12, color: _kSub),
        prefixIcon: Icon(icon, color: iconColor, size: 20),
        filled: true,
        fillColor: _kCard,
        border: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: const BorderSide(color: _kBorder)),
        enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: const BorderSide(color: _kBorder)),
        focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: const BorderSide(color: _kOrange, width: 1.5)),
        contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
      ),
    );
  }

  Widget _buildTextField({
    required TextEditingController controller,
    required String label,
    required String hint,
    required IconData icon,
    bool required = false,
    TextInputType? keyboardType,
    int maxLines = 1,
    String? Function(String?)? validator,
  }) {
    return TextFormField(
      controller: controller,
      keyboardType: keyboardType,
      maxLines: maxLines,
      validator: validator ?? (required ? (v) => (v == null || v.trim().isEmpty) ? '$label obligatwa' : null : null),
      decoration: InputDecoration(
        labelText: label,
        hintText: hint,
        hintStyle: const TextStyle(fontSize: 12, color: _kSub),
        prefixIcon: Icon(icon, color: _kOrange, size: 20),
        filled: true,
        fillColor: _kCard,
        border: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: const BorderSide(color: _kBorder)),
        enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: const BorderSide(color: _kBorder)),
        focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: const BorderSide(color: _kOrange, width: 1.5)),
        contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
      ),
    );
  }

  Widget _buildSizeSelector() {
    final sizes = PackageSize.values;
    return Column(
      children: [
        for (int row = 0; row < 2; row++) ...[
          if (row > 0) const SizedBox(height: 8),
          Row(
            children: [
              for (int col = 0; col < 2; col++) ...[
                if (col > 0) const SizedBox(width: 8),
                Expanded(
                  child: Builder(
                    builder: (_) {
                      final size = sizes[row * 2 + col];
                      final isSelected = _selectedSize == size;
                      final surcharge = _getSizeSurcharge(size);
                      return GestureDetector(
                        onTap: () {
                          HapticFeedback.selectionClick();
                          setState(() => _selectedSize = size);
                        },
                        child: AnimatedContainer(
                          duration: const Duration(milliseconds: 180),
                          padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 10),
                          decoration: BoxDecoration(
                            color: isSelected ? _kOrangeLight : _kCard,
                            borderRadius: BorderRadius.circular(12),
                            border: Border.all(
                              color: isSelected ? _kOrange : _kBorder,
                              width: isSelected ? 1.8 : 1,
                            ),
                          ),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Row(
                                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                children: [
                                  Icon(size.icon, color: isSelected ? _kOrange : _kSub, size: 18),
                                  Text(
                                    surcharge == 0 ? 'Baz' : '+${surcharge.toInt()}G',
                                    style: TextStyle(
                                      fontSize: 11,
                                      fontWeight: FontWeight.w800,
                                      color: isSelected ? _kOrange : _kSub,
                                    ),
                                  ),
                                ],
                              ),
                              const SizedBox(height: 6),
                              Text(
                                size.label,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: TextStyle(
                                  fontSize: 12.5,
                                  fontWeight: FontWeight.w800,
                                  color: isSelected ? _kOrange : _kText,
                                ),
                              ),
                              Text(
                                size.desc,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: const TextStyle(fontSize: 10, color: _kSub),
                              ),
                            ],
                          ),
                        ),
                      );
                    },
                  ),
                ),
              ],
            ],
          ),
        ],
      ],
    );
  }

  Widget _buildZoneComparisonChips() {
    final zPrices = _pricingConfig?['zone_route_prices'] as Map<String, dynamic>? ?? {};
    final zDists = _pricingConfig?['zone_route_distances'] as Map<String, dynamic>? ?? {};
    final keys = {...zPrices.keys, ...zDists.keys};
    final pairs = <Map<String, dynamic>>[];
    for (final k in keys) {
      final parts = k.split('|');
      if (parts.length != 2) continue;
      if (parts[0].toLowerCase() == _pickupZone.toLowerCase()) {
        pairs.add({'key': k, 'other': parts[1]});
      } else if (parts[1].toLowerCase() == _pickupZone.toLowerCase()) {
        pairs.add({'key': k, 'other': parts[0]});
      }
    }
    if (pairs.isEmpty) return const SizedBox.shrink();
    return Container(
      margin: const EdgeInsets.only(top: 8),
      padding: const EdgeInsets.all(10),
      decoration: BoxDecoration(
        color: const Color(0xFFF8FAFC),
        borderRadius: BorderRadius.circular(10),
        border: Border.all(color: _kBorder),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            'Trajè konpare soti $_pickupZone:',
            style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w700, color: _kSub),
          ),
          const SizedBox(height: 6),
          Wrap(
            spacing: 6,
            runSpacing: 6,
            children: pairs.map((p) {
              final k = p['key'] as String;
              final other = p['other'] as String;
              final km = zDists[k];
              final pr = zPrices[k];
              final active = _dropoffZone.toLowerCase() == other.toLowerCase();
              final label = [
                '→ $other',
                if (km != null) '($km km)',
                if (pr != null) '• $pr HTG',
              ].join(' ');
              return GestureDetector(
                onTap: () => setState(() {
                  _dropoffZone = other;
                  _dropoffStreet = null;
                }),
                child: Container(
                  padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 5),
                  decoration: BoxDecoration(
                    color: active ? _kOrangeLight : Colors.white,
                    borderRadius: BorderRadius.circular(8),
                    border: Border.all(color: active ? _kOrange : _kBorder),
                  ),
                  child: Text(
                    label,
                    style: TextStyle(
                      fontSize: 11,
                      fontWeight: FontWeight.w600,
                      color: active ? _kOrange : _kText,
                    ),
                  ),
                ),
              );
            }).toList(),
          ),
        ],
      ),
    );
  }

  Widget _buildPaymentLogo(String id) {
    if (id == 'MONCASH') {
      return ClipRRect(
        borderRadius: BorderRadius.circular(8),
        child: Image.asset(
          'assets/images/moncash.png',
          width: 34,
          height: 34,
          fit: BoxFit.cover,
        ),
      );
    }
    if (id == 'NATCASH') {
      return ClipRRect(
        borderRadius: BorderRadius.circular(8),
        child: Image.asset(
          'assets/images/natcash.jpg',
          width: 34,
          height: 34,
          fit: BoxFit.cover,
        ),
      );
    }
    return Container(
      width: 34,
      height: 34,
      decoration: BoxDecoration(
        color: const Color(0xFFECFDF5),
        borderRadius: BorderRadius.circular(8),
        border: Border.all(color: const Color(0xFFA7F3D0)),
      ),
      alignment: Alignment.center,
      child: const Icon(Icons.payments_rounded, color: Color(0xFF059669), size: 18),
    );
  }

  Widget _buildPaymentSelector() {
    final schedLabel = '${_scheduledTime.hour.toString().padLeft(2, '0')}:${_scheduledTime.minute.toString().padLeft(2, '0')}';
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        const Text(
          'Lè Ramasaj (kilè livrè a dwe pase?)',
          style: TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: _kText),
        ),
        const SizedBox(height: 8),
        Row(
          children: [
            Expanded(
              child: GestureDetector(
                onTap: () => setState(() => _pickupTimeMode = 'NOW'),
                child: Container(
                  padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                  decoration: BoxDecoration(
                    color: _pickupTimeMode == 'NOW' ? _kOrangeLight : _kCard,
                    borderRadius: BorderRadius.circular(12),
                    border: Border.all(color: _pickupTimeMode == 'NOW' ? _kOrange : _kBorder, width: _pickupTimeMode == 'NOW' ? 1.5 : 1),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text('Kounye a', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800, color: _pickupTimeMode == 'NOW' ? _kOrange : _kText)),
                      const Text('30–60 minit', style: TextStyle(fontSize: 10, color: _kSub)),
                    ],
                  ),
                ),
              ),
            ),
            const SizedBox(width: 8),
            Expanded(
              child: GestureDetector(
                onTap: () async {
                  setState(() => _pickupTimeMode = 'SCHEDULED');
                  final picked = await showTimePicker(context: context, initialTime: _scheduledTime);
                  if (picked != null && mounted) {
                    setState(() => _scheduledTime = picked);
                  }
                },
                child: Container(
                  padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                  decoration: BoxDecoration(
                    color: _pickupTimeMode == 'SCHEDULED' ? _kOrangeLight : _kCard,
                    borderRadius: BorderRadius.circular(12),
                    border: Border.all(color: _pickupTimeMode == 'SCHEDULED' ? _kOrange : _kBorder, width: _pickupTimeMode == 'SCHEDULED' ? 1.5 : 1),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text('Chwazi yon Lè', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800, color: _pickupTimeMode == 'SCHEDULED' ? _kOrange : _kText)),
                      Text(
                        _pickupTimeMode == 'SCHEDULED' ? 'Jodi a a $schedLabel' : 'Pwograme lè a',
                        style: const TextStyle(fontSize: 10, color: _kSub),
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ],
        ),
        const SizedBox(height: 14),
        const Text(
          'Ki moun k ap peye livrezon an?',
          style: TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: _kText),
        ),
        const SizedBox(height: 8),
        Row(
          children: [
            Expanded(
              child: GestureDetector(
                onTap: () => setState(() => _payerRole = 'SENDER'),
                child: Container(
                  padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                  decoration: BoxDecoration(
                    color: _payerRole == 'SENDER' ? _kOrangeLight : _kCard,
                    borderRadius: BorderRadius.circular(12),
                    border: Border.all(color: _payerRole == 'SENDER' ? _kOrange : _kBorder, width: _payerRole == 'SENDER' ? 1.5 : 1),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text('Ekspeditè (Mwen)', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800, color: _payerRole == 'SENDER' ? _kOrange : _kText)),
                      const Text('Lè livrè a pran l', style: TextStyle(fontSize: 10, color: _kSub)),
                    ],
                  ),
                ),
              ),
            ),
            const SizedBox(width: 8),
            Expanded(
              child: GestureDetector(
                onTap: () => setState(() => _payerRole = 'RECEIVER'),
                child: Container(
                  padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                  decoration: BoxDecoration(
                    color: _payerRole == 'RECEIVER' ? _kOrangeLight : _kCard,
                    borderRadius: BorderRadius.circular(12),
                    border: Border.all(color: _payerRole == 'RECEIVER' ? _kOrange : _kBorder, width: _payerRole == 'RECEIVER' ? 1.5 : 1),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text('Destinatè a', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800, color: _payerRole == 'RECEIVER' ? _kOrange : _kText)),
                      const Text('Lè pake a rive', style: TextStyle(fontSize: 10, color: _kSub)),
                    ],
                  ),
                ),
              ),
            ),
          ],
        ),
        const SizedBox(height: 12),
        ..._paymentMethods.map((pm) {
        final isSelected = _selectedPayment == pm['id'];
        return GestureDetector(
          onTap: () {
            HapticFeedback.selectionClick();
            setState(() => _selectedPayment = pm['id'] as String);
          },
          child: AnimatedContainer(
            duration: const Duration(milliseconds: 180),
            margin: const EdgeInsets.only(bottom: 8),
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
            decoration: BoxDecoration(
              color: isSelected ? _kOrangeLight : _kCard,
              borderRadius: BorderRadius.circular(12),
              border: Border.all(color: isSelected ? _kOrange : _kBorder, width: isSelected ? 2 : 1),
            ),
            child: Row(
              children: [
                _buildPaymentLogo(pm['id'] as String),
                const SizedBox(width: 12),
                Expanded(
                  child: Text(
                    pm['name'] as String,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(
                      fontSize: 14,
                      fontWeight: FontWeight.w600,
                      color: isSelected ? _kOrange : _kText,
                    ),
                  ),
                ),
                if (isSelected) const Icon(Icons.check_circle_rounded, color: _kOrange, size: 20),
              ],
            ),
          ),
        );
      }),
      ],
    );
  }

  Widget _buildPriceSummary() {
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: _kCard,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: _kBorder),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Row(
            children: [
              Icon(Icons.receipt_long_rounded, color: _kOrange, size: 18),
              SizedBox(width: 6),
              Text('Rezime Frè Kourye', style: TextStyle(fontSize: 14, fontWeight: FontWeight.w800, color: _kOrange)),
            ],
          ),
          const SizedBox(height: 10),
          _priceRow(
            _customRoutePrice != null
                ? 'Tarif espesyal (${_pickupStreet ?? _pickupZone} → ${_dropoffStreet ?? _dropoffZone})'
                : _distanceKm != null && (_pricingMode == 'per_km' || _pricingMode == 'zone_plus_km')
                    ? 'Distans (${_distanceKm!.toStringAsFixed(2)} km)'
                    : 'Zòn ($_pickupZone → $_dropoffZone)',
            '${_effectiveBaseFee.toInt()} HTG',
          ),
          if (_distanceKm != null && _pricingMode == 'zone_flat' && _customRoutePrice == null)
            _priceRow('Distans estime', '${_distanceKm!.toStringAsFixed(2)} km'),
          if (_getSizeSurcharge(_selectedSize) > 0)
            _priceRow('Sipleman gwosè (${_selectedSize.label})', '+${_getSizeSurcharge(_selectedSize).toInt()} HTG'),
          _priceRow('Frè sèvis platfòm', '${_serviceFee.toInt()} HTG'),
          const Divider(height: 16),
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              const Text('TOTAL POU PEYE', style: TextStyle(fontSize: 13, fontWeight: FontWeight.w900, color: _kText)),
              Text(
                '${_totalFee.toInt()} HTG',
                style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w900, color: _kOrange),
              ),
            ],
          ),
        ],
      ),
    );
  }

  Widget _priceRow(String label, String value) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 3),
      child: Row(
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [
          Expanded(child: Text(label, style: const TextStyle(fontSize: 12, color: _kSub))),
          Text(value, style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: _kText)),
        ],
      ),
    );
  }

  Widget _buildSubmitButton() {
    return SizedBox(
      height: 56,
      child: ElevatedButton.icon(
        onPressed: _isSubmitting ? null : _submit,
        icon: _isSubmitting
            ? const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2.5, color: Colors.white))
            : const Icon(Icons.send_rounded, size: 20),
        label: Text(
          _isSubmitting ? 'Ap anrejistre pake a...' : 'Voye Livrè Vin Chèche Pake a',
          maxLines: 1,
          overflow: TextOverflow.ellipsis,
          style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w800),
        ),
        style: ElevatedButton.styleFrom(
          backgroundColor: _kOrange,
          foregroundColor: Colors.white,
          elevation: 4,
          shadowColor: _kOrange.withValues(alpha: 0.4),
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
        ),
      ),
    );
  }
}

// ─── Dyalòg Siksè ─────────────────────────────────────────────────────────────
class _SuccessDialog extends StatelessWidget {
  final String orderNumber;
  final double fee;
  final VoidCallback onTrack;
  final VoidCallback onHome;

  const _SuccessDialog({
    required this.orderNumber,
    required this.fee,
    required this.onTrack,
    required this.onHome,
  });

  @override
  Widget build(BuildContext context) {
    return Dialog(
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
      child: Padding(
        padding: const EdgeInsets.all(24),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Container(
              width: 72,
              height: 72,
              decoration: const BoxDecoration(
                color: Color(0xFFD1FAE5),
                shape: BoxShape.circle,
              ),
              child: const Icon(Icons.check_circle_rounded, color: Color(0xFF059669), size: 44),
            ),
            const SizedBox(height: 16),
            const Text(
              'Demann Pake Voye!',
              style: TextStyle(fontSize: 21, fontWeight: FontWeight.w900, color: Color(0xFF059669)),
            ),
            const SizedBox(height: 8),
            const Text(
              'Livrè nou yo resevwa demann ou an. Y ap pase chèche pake a epi livre l pou ou.',
              textAlign: TextAlign.center,
              style: TextStyle(fontSize: 13, color: Color(0xFF64748B)),
            ),
            const SizedBox(height: 16),
            Container(
              padding: const EdgeInsets.all(14),
              decoration: BoxDecoration(
                color: const Color(0xFFFFF3EB),
                borderRadius: BorderRadius.circular(12),
              ),
              child: Column(
                children: [
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      const Text('Nimewo pake:', style: TextStyle(fontSize: 12, color: Color(0xFF64748B))),
                      const SizedBox(width: 8),
                      Flexible(
                        child: Text(
                          orderNumber,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w900, color: _kOrange),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 6),
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      const Text('Total frè:', style: TextStyle(fontSize: 12, color: Color(0xFF64748B))),
                      Text('${fee.toInt()} HTG', style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w900)),
                    ],
                  ),
                ],
              ),
            ),
            const SizedBox(height: 20),
            Row(
              children: [
                Expanded(
                  child: OutlinedButton(
                    onPressed: onHome,
                    style: OutlinedButton.styleFrom(
                      side: const BorderSide(color: Color(0xFFE2E8F0)),
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                      padding: const EdgeInsets.symmetric(vertical: 12),
                    ),
                    child: const Text('Akèy', style: TextStyle(fontWeight: FontWeight.w700)),
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: ElevatedButton(
                    onPressed: onTrack,
                    style: ElevatedButton.styleFrom(
                      backgroundColor: const Color(0xFFFF6000),
                      foregroundColor: Colors.white,
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                      padding: const EdgeInsets.symmetric(vertical: 12),
                    ),
                    child: const Text('Swivi Pake', style: TextStyle(fontWeight: FontWeight.w800)),
                  ),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}
