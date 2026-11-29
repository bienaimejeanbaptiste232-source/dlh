// ignore_for_file: use_build_context_synchronously
import 'dart:math' as math;
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../providers/app_providers.dart';
import '../services/supabase_service.dart';

// ─── Konstant ─────────────────────────────────────────────────────────────────
const Color _kOrange = Color(0xFFFF6000);
const Color _kOrangeLight = Color(0xFFFFF3EB);
const Color _kCard = Colors.white;
const Color _kBg = Color(0xFFF8FAFC);
const Color _kBorder = Color(0xFFE2E8F0);
const Color _kText = Color(0xFF1E293B);
const Color _kSub = Color(0xFF64748B);
const double _kServiceFee = 50.0;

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
  bool _isSubmitting = false;
  late AnimationController _fadeCtrl;
  late Animation<double> _fadeAnim;

  String _pickupZone = 'Sant Vil';
  String _dropoffZone = 'Sant Vil';

  Map<String, double> _zones = {
    'Sant Vil': 475.0,
    'Carénage': 160.0,
    'Haut-du-Cap': 160.0,
    'Baryè Boutèy / Vertières': 160.0,
    'Vaudreuil': 200.0,
    'Petite Anse': 220.0,
    'Madan Kolo': 250.0,
    'Bande du Nord': 300.0,
    'Labadie': 400.0,
  };

  final List<Map<String, dynamic>> _paymentMethods = [
    {'id': 'CASH_ON_DELIVERY', 'name': 'Kach nan men livrè a', 'icon': Icons.payments_rounded, 'color': Colors.amber},
    {'id': 'MONCASH', 'name': 'MonCash (Digicel)', 'icon': Icons.account_balance_wallet_rounded, 'color': Color(0xFFE53E3E)},
    {'id': 'NATCASH', 'name': 'Natcash (Natcom)', 'icon': Icons.phone_android_rounded, 'color': Color(0xFF2B6CB0)},
  ];

  double get _zoneFee {
    final pFee = _zones[_pickupZone] ?? 475.0;
    final dFee = _zones[_dropoffZone] ?? 475.0;
    return math.max(pFee, dFee);
  }

  double get _totalFee => _zoneFee + _selectedSize.surcharge + _kServiceFee;

  @override
  void initState() {
    super.initState();
    _fadeCtrl = AnimationController(vsync: this, duration: const Duration(milliseconds: 500));
    _fadeAnim = CurvedAnimation(parent: _fadeCtrl, curve: Curves.easeOut);
    _fadeCtrl.forward();
    _loadInitialData();
  }

  Future<void> _loadInitialData() async {
    try {
      final zonesFuture = ref.read(deliveryZonesProvider.future);
      final userFuture = SupabaseService().getCurrentUser();
      final dynZones = await zonesFuture;
      final user = await userFuture;

      if (!mounted) return;
      setState(() {
        if (dynZones.isNotEmpty) {
          final merged = Map<String, double>.from(_zones);
          for (final entry in dynZones.entries) {
            merged[entry.key] = entry.value;
          }
          _zones = merged;
          if (!_zones.containsKey(_pickupZone)) _pickupZone = _zones.keys.first;
          if (!_zones.containsKey(_dropoffZone)) _dropoffZone = _zones.keys.first;
        }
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

    try {
      final descText = _descCtrl.text.trim().isNotEmpty
          ? '${_selectedSize.label} — ${_descCtrl.text.trim()}'
          : _selectedSize.label;

      final result = await SupabaseService().createPackageDelivery(
        pickupAddress: '$_pickupZone • ${_pickupCtrl.text.trim()}',
        dropoffAddress: '$_dropoffZone • ${_dropoffCtrl.text.trim()}',
        pickupContactName: _senderNameCtrl.text.trim(),
        pickupContactPhone: _senderPhoneCtrl.text.trim(),
        recipientName: _recipientNameCtrl.text.trim(),
        recipientPhone: _recipientPhoneCtrl.text.trim(),
        packageSize: _selectedSize.code,
        packageDescription: descText,
        estimatedWeight: _weightCtrl.text.trim().isEmpty ? null : _weightCtrl.text.trim(),
        deliveryFee: _zoneFee + _selectedSize.surcharge,
        serviceFee: _kServiceFee,
        paymentMethod: _selectedPayment,
        notes: _notesCtrl.text.trim().isEmpty ? null : _notesCtrl.text.trim(),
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
            padding: const EdgeInsets.fromLTRB(16, 12, 16, 120),
            children: [
              _buildHeroBanner(),
              const SizedBox(height: 20),

              // 1. RAMASAJ (PICKUP)
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Expanded(
                    child: _buildSectionTitle('📍 Kote Pou Pran Pake a', 'Adrès kote livrè a ap pase chèche l'),
                  ),
                  if (savedLoc.address.isNotEmpty)
                    TextButton.icon(
                      onPressed: () {
                        setState(() => _pickupCtrl.text = savedLoc.address);
                      },
                      icon: const Icon(Icons.my_location_rounded, size: 15, color: _kOrange),
                      label: const Text('Adrès mwen', style: TextStyle(fontSize: 11, fontWeight: FontWeight.w700, color: _kOrange)),
                    ),
                ],
              ),
              _buildZoneSelector(
                label: 'Zòn Ramasaj',
                value: _pickupZone,
                onChanged: (v) => setState(() => _pickupZone = v),
              ),
              const SizedBox(height: 10),
              _buildAddressField(
                controller: _pickupCtrl,
                hint: 'Egz: Rue 15 A, Devan Kay Jòj',
                label: 'Adrès egzak pou pran pake a *',
                icon: Icons.location_on_rounded,
                iconColor: _kOrange,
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

              const SizedBox(height: 22),

              // 2. DESTINASYON (DROPOFF)
              _buildSectionTitle('🏠 Kote Pou Livre Pake a', 'Adrès moun k ap resevwa pake a'),
              _buildZoneSelector(
                label: 'Zòn Livrezon',
                value: _dropoffZone,
                onChanged: (v) => setState(() => _dropoffZone = v),
              ),
              const SizedBox(height: 10),
              _buildAddressField(
                controller: _dropoffCtrl,
                hint: 'Egz: Rue 24 B, Prè Legliz Sant Vil',
                label: 'Adrès destinasyon egzak *',
                icon: Icons.flag_rounded,
                iconColor: const Color(0xFF10B981),
              ),
              const SizedBox(height: 10),
              _buildTextField(
                controller: _recipientNameCtrl,
                label: 'Non Destinatè',
                hint: 'Egz: Marie Joseph',
                icon: Icons.person_rounded,
                required: false,
              ),
              const SizedBox(height: 10),
              _buildTextField(
                controller: _recipientPhoneCtrl,
                label: 'Nimewo Telefòn Destinatè *',
                hint: 'Egz: 509-3344-5566',
                icon: Icons.phone_rounded,
                keyboardType: TextInputType.phone,
                required: true,
                validator: (v) => (v == null || v.trim().isEmpty) ? 'Nimewo telefòn obligatwa' : null,
              ),

              const SizedBox(height: 22),

              // 3. KALITE PAKE
              _buildSectionTitle('📦 Detay Pake a', 'Chwazi gwosè epi di sa k ladan l'),
              _buildSizeSelector(),
              const SizedBox(height: 10),
              _buildTextField(
                controller: _descCtrl,
                label: 'Sa ki nan pake a *',
                hint: 'Egz: Dokiman, 1 pè soulye, bwat manje...',
                icon: Icons.description_outlined,
                required: true,
                validator: (v) => (v == null || v.trim().isEmpty) ? 'Tanpri di sa ki nan pake a' : null,
              ),
              const SizedBox(height: 10),
              _buildTextField(
                controller: _weightCtrl,
                label: 'Estimasyon pwa (opsyonèl)',
                hint: 'Egz: 2 kg, 5 lbs',
                icon: Icons.scale_rounded,
                required: false,
              ),

              const SizedBox(height: 22),

              // 4. PEMAN
              _buildSectionTitle('💳 Metòd Peman', 'Kijan ou vle peye sèvis livrezon an'),
              _buildPaymentSelector(),
              const SizedBox(height: 12),
              _buildTextField(
                controller: _notesCtrl,
                label: 'Nòt pou livrè a (opsyonèl)',
                hint: 'Egz: Rele mwen avan ou rive, pake a frajil...',
                icon: Icons.sticky_note_2_rounded,
                required: false,
                maxLines: 3,
              ),

              const SizedBox(height: 22),
              _buildPriceSummary(),
              const SizedBox(height: 20),
              _buildSubmitButton(),
            ],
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
      flexibleSpace: Container(
        decoration: const BoxDecoration(
          gradient: LinearGradient(
            colors: [Color(0xFFFF6000), Color(0xFFFF8C42)],
            begin: Alignment.topLeft,
            end: Alignment.bottomRight,
          ),
        ),
      ),
    );
  }

  Widget _buildHeroBanner() {
    return Container(
      padding: const EdgeInsets.all(18),
      decoration: BoxDecoration(
        gradient: const LinearGradient(
          colors: [Color(0xFFFF6000), Color(0xFFFF8C42)],
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
        ),
        borderRadius: BorderRadius.circular(16),
        boxShadow: [
          BoxShadow(color: _kOrange.withValues(alpha: 0.3), blurRadius: 12, offset: const Offset(0, 4)),
        ],
      ),
      child: Row(
        children: [
          const Icon(Icons.moped_rounded, color: Colors.white, size: 44),
          const SizedBox(width: 14),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text(
                  'Nou Pase Chèche Pake Ou!',
                  style: TextStyle(color: Colors.white, fontSize: 15, fontWeight: FontWeight.w900),
                ),
                const SizedBox(height: 4),
                Text(
                  'Yon livrè ap pase pran pake a lakay ou epi al livre l nan 30-60 min.',
                  style: TextStyle(color: Colors.white.withValues(alpha: 0.92), fontSize: 12),
                ),
                const SizedBox(height: 8),
                Row(
                  children: [
                    _heroBadge(Icons.timer_rounded, '30-60 min'),
                    const SizedBox(width: 8),
                    _heroBadge(Icons.verified_rounded, 'Sekirize'),
                    const SizedBox(width: 8),
                    _heroBadge(Icons.track_changes_rounded, 'Swivi'),
                  ],
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _heroBadge(IconData icon, String label) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
      decoration: BoxDecoration(
        color: Colors.white.withValues(alpha: 0.2),
        borderRadius: BorderRadius.circular(20),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(icon, color: Colors.white, size: 11),
          const SizedBox(width: 3),
          Text(label, style: const TextStyle(color: Colors.white, fontSize: 10, fontWeight: FontWeight.w700)),
        ],
      ),
    );
  }

  Widget _buildSectionTitle(String title, String subtitle) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(title, style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w800, color: _kText)),
          Text(subtitle, style: const TextStyle(fontSize: 12, color: _kSub)),
        ],
      ),
    );
  }

  Widget _buildZoneSelector({
    required String label,
    required String value,
    required ValueChanged<String> onChanged,
  }) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 4),
      decoration: BoxDecoration(
        color: _kCard,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: _kBorder),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Padding(
            padding: const EdgeInsets.only(top: 6),
            child: Text(label, style: const TextStyle(fontSize: 11, color: _kSub, fontWeight: FontWeight.w600)),
          ),
          DropdownButtonHideUnderline(
            child: DropdownButton<String>(
              value: _zones.containsKey(value) ? value : _zones.keys.first,
              isExpanded: true,
              icon: const Icon(Icons.keyboard_arrow_down_rounded, color: _kOrange),
              items: _zones.entries.map((e) {
                return DropdownMenuItem(
                  value: e.key,
                  child: Row(
                    children: [
                      const Icon(Icons.location_city_rounded, size: 16, color: _kOrange),
                      const SizedBox(width: 8),
                      Expanded(
                        child: Text(
                          e.key,
                          style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w600),
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                      Text('${e.value.toInt()} HTG', style: const TextStyle(fontSize: 12, color: _kSub, fontWeight: FontWeight.w700)),
                    ],
                  ),
                );
              }).toList(),
              onChanged: (v) {
                if (v != null) onChanged(v);
              },
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildAddressField({
    required TextEditingController controller,
    required String hint,
    required String label,
    required IconData icon,
    required Color iconColor,
  }) {
    return TextFormField(
      controller: controller,
      maxLines: 2,
      validator: (v) => (v == null || v.trim().isEmpty) ? '$label obligatwa' : null,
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
    return Column(
      children: PackageSize.values.map((size) {
        final isSelected = _selectedSize == size;
        return GestureDetector(
          onTap: () {
            HapticFeedback.selectionClick();
            setState(() => _selectedSize = size);
          },
          child: AnimatedContainer(
            duration: const Duration(milliseconds: 200),
            margin: const EdgeInsets.only(bottom: 8),
            padding: const EdgeInsets.all(14),
            decoration: BoxDecoration(
              color: isSelected ? _kOrangeLight : _kCard,
              borderRadius: BorderRadius.circular(12),
              border: Border.all(
                color: isSelected ? _kOrange : _kBorder,
                width: isSelected ? 2 : 1,
              ),
            ),
            child: Row(
              children: [
                Container(
                  padding: const EdgeInsets.all(8),
                  decoration: BoxDecoration(
                    color: isSelected ? _kOrange : const Color(0xFFF1F5F9),
                    shape: BoxShape.circle,
                  ),
                  child: Icon(size.icon, color: isSelected ? Colors.white : _kSub, size: 20),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(size.label, style: TextStyle(
                        fontSize: 14,
                        fontWeight: FontWeight.w700,
                        color: isSelected ? _kOrange : _kText,
                      )),
                      Text(size.desc, style: const TextStyle(fontSize: 11, color: _kSub)),
                    ],
                  ),
                ),
                Text(
                  size.surcharge == 0 ? 'Tarif baz' : '+${size.surcharge.toInt()} HTG',
                  style: TextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.w800,
                    color: isSelected ? _kOrange : _kSub,
                  ),
                ),
                if (isSelected) ...[
                  const SizedBox(width: 6),
                  const Icon(Icons.check_circle_rounded, color: _kOrange, size: 20),
                ],
              ],
            ),
          ),
        );
      }).toList(),
    );
  }

  Widget _buildPaymentSelector() {
    return Column(
      children: _paymentMethods.map((pm) {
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
                Icon(pm['icon'] as IconData, color: pm['color'] as Color, size: 24),
                const SizedBox(width: 12),
                Text(pm['name'] as String, style: TextStyle(
                  fontSize: 14,
                  fontWeight: FontWeight.w600,
                  color: isSelected ? _kOrange : _kText,
                )),
                const Spacer(),
                if (isSelected) const Icon(Icons.check_circle_rounded, color: _kOrange, size: 20),
              ],
            ),
          ),
        );
      }).toList(),
    );
  }

  Widget _buildPriceSummary() {
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: _kOrangeLight,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: _kOrange.withValues(alpha: 0.3)),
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
          _priceRow('Zòn ($_pickupZone → $_dropoffZone)', '${_zoneFee.toInt()} HTG'),
          if (_selectedSize.surcharge > 0)
            _priceRow('Sipleman gwosè (${_selectedSize.label})', '+${_selectedSize.surcharge.toInt()} HTG'),
          _priceRow('Frè sèvis platfòm', '${_kServiceFee.toInt()} HTG'),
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
                      Text(orderNumber, style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w900, color: Color(0xFFFF6000))),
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
