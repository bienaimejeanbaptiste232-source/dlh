// ignore_for_file: use_build_context_synchronously
import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:url_launcher/url_launcher.dart';
import '../providers/app_providers.dart';
import '../services/supabase_service.dart';

const Color _kOrange = Color(0xFFFF6000);
const Color _kBg = Color(0xFFF8FAFC);
const Color _kCard = Colors.white;
const Color _kText = Color(0xFF1E293B);
const Color _kSub = Color(0xFF64748B);
const Color _kBorder = Color(0xFFE2E8F0);

class PackageTrackingScreen extends ConsumerStatefulWidget {
  final String packageId;
  const PackageTrackingScreen({super.key, required this.packageId});

  @override
  ConsumerState<PackageTrackingScreen> createState() => _PackageTrackingScreenState();
}

class _PackageTrackingScreenState extends ConsumerState<PackageTrackingScreen> {
  Map<String, dynamic>? _package;
  bool _loading = true;
  bool _cancelling = false;
  String? _error;
  Timer? _pollTimer;

  @override
  void initState() {
    super.initState();
    _load();
    _pollTimer = Timer.periodic(const Duration(seconds: 5), (_) {
      if (mounted) _load(silent: true);
    });
  }

  @override
  void dispose() {
    _pollTimer?.cancel();
    super.dispose();
  }

  Future<void> _load({bool silent = false}) async {
    if (!silent) {
      setState(() {
        _loading = true;
        _error = null;
      });
    }
    try {
      final data = await SupabaseService().getPackageDelivery(widget.packageId);
      if (!mounted) return;
      setState(() {
        _package = data;
        _loading = false;
      });
    } catch (e) {
      if (!mounted || silent) return;
      setState(() {
        _error = e.toString();
        _loading = false;
      });
    }
  }

  Future<void> _cancelPackage() async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Anile pake sa a?', style: TextStyle(fontWeight: FontWeight.w800)),
        content: const Text('Èske ou sèten ou vle anile demann ranmasaj pake sa a?'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Non')),
          ElevatedButton(
            onPressed: () => Navigator.pop(ctx, true),
            style: ElevatedButton.styleFrom(backgroundColor: Colors.red, foregroundColor: Colors.white),
            child: const Text('Wi, Anile l'),
          ),
        ],
      ),
    );
    if (confirmed != true || _package == null) return;

    setState(() => _cancelling = true);
    final ok = await SupabaseService().cancelPackageDelivery(
      _package!['id'].toString(),
      reason: 'Anile pa kliyan an',
    );
    if (!mounted) return;
    setState(() => _cancelling = false);
    if (ok) {
      ref.invalidate(myPackagesProvider);
      await _load();
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Pake a anile avèk siksè.'), backgroundColor: Colors.orange),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: _kBg,
      appBar: AppBar(
        backgroundColor: _kOrange,
        foregroundColor: Colors.white,
        title: const Text('Swivi Pake a', style: TextStyle(fontWeight: FontWeight.w800)),
        leading: IconButton(
          icon: const Icon(Icons.arrow_back_ios_new_rounded),
          onPressed: () => context.canPop() ? context.pop() : context.go('/orders'),
        ),
        actions: [
          IconButton(
            icon: const Icon(Icons.refresh_rounded),
            onPressed: () => _load(),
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
      ),
      body: _loading
          ? const Center(child: CircularProgressIndicator(color: _kOrange))
          : _error != null
              ? _buildError()
              : _package == null
                  ? _buildNotFound()
                  : _buildContent(),
    );
  }

  Widget _buildError() {
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(24),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            const Icon(Icons.error_outline_rounded, color: Colors.red, size: 48),
            const SizedBox(height: 12),
            Text('Erè: $_error', textAlign: TextAlign.center, style: const TextStyle(color: _kSub)),
            const SizedBox(height: 16),
            ElevatedButton(
              onPressed: () => _load(),
              style: ElevatedButton.styleFrom(backgroundColor: _kOrange, foregroundColor: Colors.white),
              child: const Text('Eseye ankò'),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildNotFound() {
    return const Center(
      child: Text('Pake a pa jwenn.', style: TextStyle(color: _kSub, fontSize: 16)),
    );
  }

  Widget _buildContent() {
    final pkg = _package!;
    final status = (pkg['status'] ?? 'PENDING').toString().toUpperCase();
    final orderNum = (pkg['order_number'] ?? 'DLH-PKG').toString();
    final deliveryFee = (pkg['delivery_fee'] as num?)?.toDouble() ?? 475.0;
    final serviceFee = (pkg['service_fee'] as num?)?.toDouble() ?? 50.0;
    final totalFee = deliveryFee + serviceFee;
    final pickup = (pkg['pickup_address'] ?? '').toString();
    final dropoff = (pkg['dropoff_address'] ?? '').toString();
    final recipient = (pkg['recipient_name'] ?? '').toString();
    final recipientPhone = (pkg['recipient_phone'] ?? '').toString();
    final desc = (pkg['package_description'] ?? pkg['package_size'] ?? 'SMALL').toString();
    final payment = (pkg['payment_method'] ?? 'CASH_ON_DELIVERY').toString();
    final rawNotes = (pkg['notes'] ?? '').toString();
    final pinMatch = RegExp(r'\[PIN:(\d{4})\]').firstMatch(rawNotes);
    final pinCode = pinMatch?.group(1);
    final timeMatch = RegExp(r'\[LE:(.*?)\]').firstMatch(rawNotes);
    final pickupTime = timeMatch?.group(1)?.trim();
    final isReceiverPay = rawNotes.contains('[PEYE:DESTINATE]');
    final cleanNotes = rawNotes
        .split('\n')
        .where((l) => !RegExp(r'^\[(PIN|PEYE|LE|ADMIN|HIST):').hasMatch(l.trim()))
        .join('\n')
        .trim();
    final payerLabel = isReceiverPay ? 'Destinatè a ap peye lè l rive' : 'Ekspeditè a ap peye lè livrè a pran l';
    final notes = [
      if (pickupTime != null && pickupTime.isNotEmpty) 'Lè Ramasaj: $pickupTime',
      if (pinCode != null) 'Kòd PIN Sekirite: $pinCode',
      'Peman: $payerLabel',
      if (cleanNotes.isNotEmpty) cleanNotes,
    ].join('\n');
    final courierName = (pkg['courier_name'] ?? '').toString();
    final courierPhone = (pkg['courier_phone'] ?? '').toString();
    final createdAt = pkg['created_at'] != null ? DateTime.tryParse(pkg['created_at'].toString()) : null;

    return RefreshIndicator(
      color: _kOrange,
      onRefresh: () => _load(),
      child: ListView(
        padding: const EdgeInsets.fromLTRB(16, 16, 16, 100),
        children: [
          _buildStatusCard(status, orderNum, createdAt),
          const SizedBox(height: 16),
          if (courierName.isNotEmpty) ...[
            _buildCourierCard(courierName, courierPhone, orderNum),
            const SizedBox(height: 16),
          ],
          _buildTimeline(status),
          const SizedBox(height: 16),
          _buildDetailsCard(pickup, dropoff, recipient, recipientPhone, desc, payment, totalFee, notes),
          const SizedBox(height: 20),
          _buildActions(status),
        ],
      ),
    );
  }

  Widget _buildCourierCard(String name, String phone, String orderNum) {
    final cleanPhone = phone.replaceAll(RegExp(r'\D'), '');
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: _kCard,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: const Color(0xFFBFDBFE)),
      ),
      child: Row(
        children: [
          Container(
            width: 44,
            height: 44,
            decoration: const BoxDecoration(color: Color(0xFFEFF6FF), shape: BoxShape.circle),
            child: const Icon(Icons.two_wheeler_rounded, color: Color(0xFF2563EB), size: 22),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text('Livrè ki asiyen an:', style: TextStyle(fontSize: 11, color: _kSub)),
                Text(name, style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w800, color: _kText)),
                if (phone.isNotEmpty)
                  Text(phone, style: const TextStyle(fontSize: 12, color: _kSub)),
              ],
            ),
          ),
          if (cleanPhone.isNotEmpty) ...[
            IconButton(
              onPressed: () => launchUrl(Uri.parse('tel:+$cleanPhone')),
              icon: const Icon(Icons.call_rounded, color: Color(0xFF059669)),
              tooltip: 'Rele livrè a',
            ),
            IconButton(
              onPressed: () {
                final msg = Uri.encodeComponent('Bonjou $name! Mwen se kliyan pake #$orderNum sou Delivery Lakay.');
                launchUrl(Uri.parse('https://wa.me/$cleanPhone?text=$msg'), mode: LaunchMode.externalApplication);
              },
              icon: const Icon(Icons.chat_rounded, color: Color(0xFF16A34A)),
              tooltip: 'WhatsApp livrè a',
            ),
          ],
        ],
      ),
    );
  }

  Widget _buildStatusCard(String status, String orderNum, DateTime? createdAt) {
    final info = _statusInfo(status);
    final c = info['color'] as Color;
    return Container(
      padding: const EdgeInsets.all(20),
      decoration: BoxDecoration(
        gradient: LinearGradient(colors: [c, c.withValues(alpha: 0.78)]),
        borderRadius: BorderRadius.circular(16),
        boxShadow: [BoxShadow(color: c.withValues(alpha: 0.3), blurRadius: 10, offset: const Offset(0, 4))],
      ),
      child: Column(
        children: [
          Icon(info['icon'] as IconData, color: Colors.white, size: 44),
          const SizedBox(height: 10),
          Text(info['label'] as String, style: const TextStyle(color: Colors.white, fontSize: 20, fontWeight: FontWeight.w900)),
          const SizedBox(height: 4),
          Text(info['desc'] as String, style: TextStyle(color: Colors.white.withValues(alpha: 0.9), fontSize: 12), textAlign: TextAlign.center),
          if (createdAt != null) ...[
            const SizedBox(height: 8),
            Text(
              'Voye le: ${createdAt.day}/${createdAt.month}/${createdAt.year} a ${createdAt.hour}h${createdAt.minute.toString().padLeft(2, '0')}',
              style: TextStyle(color: Colors.white.withValues(alpha: 0.8), fontSize: 11),
            ),
          ],
          const SizedBox(height: 10),
          Wrap(
            alignment: WrapAlignment.center,
            spacing: 8,
            runSpacing: 8,
            children: [
              GestureDetector(
                onTap: () {
                  Clipboard.setData(ClipboardData(text: orderNum));
                  ScaffoldMessenger.of(context).showSnackBar(
                    const SnackBar(content: Text('Nimewo pake kopye!'), duration: Duration(seconds: 1)),
                  );
                },
                child: Container(
                  padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 6),
                  decoration: BoxDecoration(color: Colors.white.withValues(alpha: 0.22), borderRadius: BorderRadius.circular(20)),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Text(orderNum, style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w900, fontSize: 14, letterSpacing: 1)),
                      const SizedBox(width: 6),
                      const Icon(Icons.copy_rounded, color: Colors.white, size: 13),
                    ],
                  ),
                ),
              ),
              GestureDetector(
                onTap: () {
                  final msg = 'Bonjou! Men nimewo kòmand Delivery Lakay ou a: #$orderNum.\nOu ka swiv livrezon an dirèkteman (san kont) sou: https://dlh.ht/track/$orderNum';
                  Clipboard.setData(ClipboardData(text: msg));
                  ScaffoldMessenger.of(context).showSnackBar(
                    const SnackBar(content: Text('Mesaj ak nimewo kòmand lan kopye! Ou ka pataje l.'), duration: Duration(seconds: 2)),
                  );
                },
                child: Container(
                  padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
                  decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(20)),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Icon(Icons.share_rounded, color: info['color'] as Color, size: 14),
                      const SizedBox(width: 5),
                      Text('Pataje Mesaj', style: TextStyle(color: info['color'] as Color, fontWeight: FontWeight.w800, fontSize: 12)),
                    ],
                  ),
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }

  Map<String, dynamic> _statusInfo(String status) {
    switch (status.toUpperCase()) {
      case 'PENDING':
        return {'label': 'Ap Tann Livrè', 'desc': 'Nou ap jwenn yon livrè pou pase chèche pake a', 'icon': Icons.access_time_rounded, 'color': const Color(0xFFD97706)};
      case 'ASSIGNED':
      case 'DRIVER_ASSIGNED':
        return {'label': 'Livrè Sou Wout Pou Pran l', 'desc': 'Livrè a aksepte epi l ap vini pran pake a', 'icon': Icons.moped_rounded, 'color': const Color(0xFF2563EB)};
      case 'PICKED_UP':
      case 'IN_TRANSIT':
        return {'label': 'Pake Pran · An Wout', 'desc': 'Livrè a gen pake a nan men l, l ap al livre l', 'icon': Icons.local_shipping_rounded, 'color': _kOrange};
      case 'DELIVERED':
        return {'label': 'Livre!', 'desc': 'Pake a livre bay destinatè a avèk siksè', 'icon': Icons.check_circle_rounded, 'color': const Color(0xFF059669)};
      case 'CANCELLED':
        return {'label': 'Anile', 'desc': 'Demann pake sa a anile', 'icon': Icons.cancel_rounded, 'color': const Color(0xFFDC2626)};
      default:
        return {'label': status, 'desc': '', 'icon': Icons.info_outline_rounded, 'color': _kSub};
    }
  }

  Widget _buildTimeline(String status) {
    final steps = [
      {'label': 'Demann Resevwa', 'icon': Icons.receipt_rounded},
      {'label': 'Livrè Asiyen', 'icon': Icons.person_pin_rounded},
      {'label': 'Pake Ranmase & An Wout', 'icon': Icons.inventory_rounded},
      {'label': 'Livre!', 'icon': Icons.check_circle_rounded},
    ];

    int currentIdx = 0;
    if (status == 'ASSIGNED' || status == 'DRIVER_ASSIGNED') {
      currentIdx = 1;
    } else if (status == 'PICKED_UP' || status == 'IN_TRANSIT') {
      currentIdx = 2;
    } else if (status == 'DELIVERED') {
      currentIdx = 3;
    } else if (status == 'CANCELLED') {
      currentIdx = -1;
    }

    return Container(
      padding: const EdgeInsets.all(18),
      decoration: BoxDecoration(color: _kCard, borderRadius: BorderRadius.circular(16), border: Border.all(color: _kBorder)),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Text('Pwogresyon Pake a', style: TextStyle(fontSize: 14, fontWeight: FontWeight.w800, color: _kText)),
          const SizedBox(height: 14),
          ...steps.asMap().entries.map((entry) {
            final i = entry.key;
            final step = entry.value;
            final isDone = i <= currentIdx && currentIdx >= 0;
            final isActive = i == currentIdx;
            return Column(
              children: [
                Row(
                  children: [
                    Container(
                      width: 36,
                      height: 36,
                      decoration: BoxDecoration(
                        color: isDone ? _kOrange : const Color(0xFFF1F5F9),
                        shape: BoxShape.circle,
                      ),
                      child: Icon(step['icon'] as IconData, color: isDone ? Colors.white : _kSub, size: 18),
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Text(
                        step['label'] as String,
                        style: TextStyle(
                          fontSize: 13,
                          fontWeight: isActive ? FontWeight.w900 : FontWeight.w500,
                          color: isActive ? _kOrange : (isDone ? _kText : _kSub),
                        ),
                      ),
                    ),
                    if (isDone && !isActive) const Icon(Icons.check_rounded, color: Color(0xFF059669), size: 18),
                    if (isActive)
                      Container(
                        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                        decoration: BoxDecoration(color: const Color(0xFFFFF3EB), borderRadius: BorderRadius.circular(10)),
                        child: const Text('Aktyèl', style: TextStyle(fontSize: 10, fontWeight: FontWeight.w800, color: _kOrange)),
                      ),
                  ],
                ),
                if (i < steps.length - 1)
                  Container(
                    margin: const EdgeInsets.only(left: 17, top: 2, bottom: 2),
                    width: 2,
                    height: 20,
                    color: i < currentIdx ? _kOrange : _kBorder,
                  ),
              ],
            );
          }),
        ],
      ),
    );
  }

  Widget _buildDetailsCard(String pickup, String dropoff, String recipient,
      String phone, String desc, String payment, double totalFee, String notes) {
    return Container(
      padding: const EdgeInsets.all(18),
      decoration: BoxDecoration(color: _kCard, borderRadius: BorderRadius.circular(16), border: Border.all(color: _kBorder)),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Text('Detay Pake a', style: TextStyle(fontSize: 14, fontWeight: FontWeight.w800, color: _kText)),
          const SizedBox(height: 14),
          _detailRow(Icons.location_on_rounded, 'Ramase nan:', pickup, const Color(0xFFFF6000)),
          _detailRow(Icons.flag_rounded, 'Livre nan:', dropoff, const Color(0xFF059669)),
          if (recipient.isNotEmpty) _detailRow(Icons.person_rounded, 'Destinatè:', recipient, const Color(0xFF2563EB)),
          _detailRow(Icons.phone_rounded, 'Telefòn Destinatè:', phone, const Color(0xFF7C3AED)),
          _detailRow(Icons.inventory_rounded, 'Pake a:', desc, _kOrange),
          _detailRow(Icons.payments_rounded, 'Peman:', payment.replaceAll('_', ' '), _kSub),
          _detailRow(Icons.local_atm_rounded, 'Total Frè:', '${totalFee.toInt()} HTG', _kOrange),
          if (notes.isNotEmpty) _detailRow(Icons.sticky_note_2_rounded, 'Nòt:', notes, _kSub),
        ],
      ),
    );
  }

  Widget _detailRow(IconData icon, String label, String value, Color iconColor) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(icon, color: iconColor, size: 18),
          const SizedBox(width: 10),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(label, style: const TextStyle(fontSize: 11, color: _kSub)),
                Text(value, style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: _kText)),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildActions(String status) {
    if (status == 'DELIVERED' || status == 'CANCELLED') {
      return SizedBox(
        height: 52,
        child: ElevatedButton.icon(
          onPressed: () => context.go('/send-package'),
          icon: const Icon(Icons.add_box_rounded),
          label: const Text('Voye yon Lòt Pake', style: TextStyle(fontWeight: FontWeight.w800)),
          style: ElevatedButton.styleFrom(
            backgroundColor: _kOrange,
            foregroundColor: Colors.white,
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
          ),
        ),
      );
    }
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Row(
          children: [
            Expanded(
              child: OutlinedButton.icon(
                onPressed: () => _load(),
                icon: const Icon(Icons.refresh_rounded, size: 18),
                label: const Text('Rafrechi', style: TextStyle(fontWeight: FontWeight.w700)),
                style: OutlinedButton.styleFrom(
                  side: const BorderSide(color: _kBorder),
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                  padding: const EdgeInsets.symmetric(vertical: 12),
                ),
              ),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: ElevatedButton.icon(
                onPressed: () => context.go('/'),
                icon: const Icon(Icons.home_rounded, size: 18),
                label: const Text('Akèy', style: TextStyle(fontWeight: FontWeight.w800)),
                style: ElevatedButton.styleFrom(
                  backgroundColor: _kOrange,
                  foregroundColor: Colors.white,
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                  padding: const EdgeInsets.symmetric(vertical: 12),
                ),
              ),
            ),
          ],
        ),
        if (status == 'PENDING') ...[
          const SizedBox(height: 10),
          TextButton.icon(
            onPressed: _cancelling ? null : _cancelPackage,
            icon: const Icon(Icons.cancel_outlined, color: Colors.red, size: 18),
            label: Text(
              _cancelling ? 'Ap anile...' : 'Anile Demann Pake Sa a',
              style: const TextStyle(color: Colors.red, fontWeight: FontWeight.w700),
            ),
          ),
        ],
      ],
    );
  }
}
