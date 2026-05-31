import React, { useState, useEffect, useRef } from "react";
import { 
  Shield, 
  User, 
  Truck, 
  Activity, 
  MapPin, 
  History, 
  Users, 
  AlertTriangle, 
  Play, 
  Square, 
  RefreshCw,
  Clock,
  Compass,
  FileText,
  TrendingUp,
  LayoutDashboard
} from "lucide-react";

// Audio Synth for Alarm Beeps (Stateless, no file asset required!)
class AudioAlarm {
  constructor() {
    this.ctx = null;
    this.intervalId = null;
  }

  start() {
    if (this.intervalId) return;
    
    // Lazy init audio context
    if (!this.ctx) {
      this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    }
    
    let isBeep = false;
    this.intervalId = setInterval(() => {
      if (this.ctx.state === "suspended") {
        this.ctx.resume();
      }
      
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(880, this.ctx.currentTime); // A5 note (high pitch buzzer)
      
      gain.gain.setValueAtTime(0.3, this.ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, this.ctx.currentTime + 0.15);
      
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      
      osc.start();
      osc.stop(this.ctx.currentTime + 0.15);
    }, 250); // Beep every 250ms for urgent warning
  }

  stop() {
    if (this.intervalId) {
      clearInterval(this.intervalId);
      this.intervalId = null;
    }
  }
}

const alarm = new AudioAlarm();
const API_URL = "https://rizvanz-deteksikantuk.hf.space/api";

function App() {
  const [currentMode, setCurrentMode] = useState("driver"); // "driver" | "admin"
  
  // Driver state
  const [driverName, setDriverName] = useState("");
  const [vehiclePlate, setVehiclePlate] = useState("");
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [driverInfo, setDriverInfo] = useState(null);
  
  // Location
  const [latitude, setLatitude] = useState(0.0);
  const [longitude, setLongitude] = useState(0.0);
  
  // Video & Detections
  const [isStreaming, setIsStreaming] = useState(false);
  const [detectionStatus, setDetectionStatus] = useState("NORMAL");
  const [elapsedClosed, setElapsedClosed] = useState(0);
  const [annotatedImage, setAnnotatedImage] = useState(null);
  const [fps, setFps] = useState(0);
  const [latestDetections, setLatestDetections] = useState([]);
  
  // Admin state
  const [adminTab, setAdminTab] = useState("overview"); // "overview" | "logs" | "drivers"
  const [globalStats, setGlobalStats] = useState({
    total_drivers: 0,
    total_drowsy_events: 0,
    drowsy_today: 0,
    recent_alerts: []
  });
  const [allLogs, setAllLogs] = useState([]);
  const [allDrivers, setAllDrivers] = useState([]);
  const [searchFilter, setSearchFilter] = useState("");
  const [isLoadingAdmin, setIsLoadingAdmin] = useState(false);
  const [activeStreams, setActiveStreams] = useState([]);
  const [isAdminLoggedIn, setIsAdminLoggedIn] = useState(false);
  const [adminUsername, setAdminUsername] = useState("");
  const [adminPassword, setAdminPassword] = useState("");
  const [adminLoginError, setAdminLoginError] = useState("");
  const [newDriverName, setNewDriverName] = useState("");
  const [newDriverVehicle, setNewDriverVehicle] = useState("");
  const [isRegisteringDriver, setIsRegisteringDriver] = useState(false);

  // Refs
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);
  const detectIntervalRef = useRef(null);
  const lastFrameTimeRef = useRef(0);
  const overlayCanvasRef = useRef(null);
  const isProcessingRef = useRef(false);

  
  // Geolocation tracking
  useEffect(() => {
    if ("geolocation" in navigator) {
      const watchId = navigator.geolocation.watchPosition(
        (position) => {
          setLatitude(position.coords.latitude);
          setLongitude(position.coords.longitude);
        },
        (error) => {
          console.error("Error getting location: ", error);
          // Set simulated coordinates if denied/unavailable (Jakarta area)
          setLatitude(-6.2088 + (Math.random() - 0.5) * 0.01);
          setLongitude(106.8456 + (Math.random() - 0.5) * 0.01);
        },
        { enableHighAccuracy: true }
      );
      return () => navigator.geolocation.clearWatch(watchId);
    }
  }, []);

  // Poll Admin Stats when in admin mode and logged in
  useEffect(() => {
    let fastPollInterval = null;
    let slowPollInterval = null;

    if (currentMode === "admin" && isAdminLoggedIn) {
      // Initial fetch
      fetchAdminStatsAndLogs();
      fetchActiveStreams();

      // Fast poll for live video feed (100ms -> 10 FPS)
      fastPollInterval = setInterval(fetchActiveStreams, 100);

      // Slow poll for heavy stats, logs and driver performa (5 seconds)
      slowPollInterval = setInterval(fetchAdminStatsAndLogs, 5000);
    } else {
      setIsLoadingAdmin(false);
    }

    return () => {
      if (fastPollInterval) clearInterval(fastPollInterval);
      if (slowPollInterval) clearInterval(slowPollInterval);
    };
  }, [currentMode, isAdminLoggedIn]);

  const fetchActiveStreams = async () => {
    try {
      const streamsRes = await fetch(`${API_URL}/active_streams`);
      if (streamsRes.ok) {
        const streamsData = await streamsRes.json();
        setActiveStreams(streamsData);
      }
    } catch (err) {
      console.error("Error fetching active streams: ", err);
    }
  };

  const fetchAdminStatsAndLogs = async () => {
    try {
      // Get global stats
      const statsRes = await fetch(`${API_URL}/stats`);
      if (statsRes.ok) {
        const statsData = await statsRes.json();
        setGlobalStats(statsData);
      }
      
      // Get detailed logs
      const logsRes = await fetch(`${API_URL}/logs?limit=50`);
      if (logsRes.ok) {
        const logsData = await logsRes.json();
        setAllLogs(logsData);
      }
      
      // Get drivers list
      const driversRes = await fetch(`${API_URL}/drivers`);
      if (driversRes.ok) {
        const driversData = await driversRes.json();
        setAllDrivers(driversData);
      }
    } catch (err) {
      console.error("Error fetching admin stats and logs: ", err);
    }
  };

  // Alarm sound handler based on status
  useEffect(() => {
    if (detectionStatus === "DROWSY" && isStreaming) {
      alarm.start();
    } else {
      alarm.stop();
    }
    return () => alarm.stop();
  }, [detectionStatus, isStreaming]);

  // Register a new driver from Admin Panel
  const handleRegisterDriver = async (e) => {
    e.preventDefault();
    if (!newDriverName || !newDriverVehicle) return;
    setIsRegisteringDriver(true);

    try {
      const res = await fetch(`${API_URL}/drivers`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: newDriverName, vehicle: newDriverVehicle })
      });

      if (res.ok) {
        alert("Driver baru berhasil didaftarkan!");
        setNewDriverName("");
        setNewDriverVehicle("");
        // Refresh admin data
        fetchAdminStatsAndLogs();
      } else {
        alert("Gagal mendaftarkan driver baru.");
      }
    } catch (err) {
      console.error("Error registering driver:", err);
      alert("Tidak dapat menghubungkan ke server.");
    } finally {
      setIsRegisteringDriver(false);
    }
  };

  // Login handler
  const handleLogin = async (e) => {
    e.preventDefault();
    if (!driverName || !vehiclePlate) return;

    try {
      const res = await fetch(`${API_URL}/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: driverName, vehicle: vehiclePlate })
      });
      
      if (res.ok) {
        const data = await res.json();
        setDriverInfo(data);
        setIsLoggedIn(true);
      } else {
        alert("Gagal melakukan login ke server.");
      }
    } catch (err) {
      alert("Tidak dapat terhubung ke server backend Flask. Pastikan app.py sudah berjalan.");
    }
  };

  // Logout driver
  const handleLogout = () => {
    stopCamera();
    setIsLoggedIn(false);
    setDriverInfo(null);
    setDriverName("");
    setVehiclePlate("");
    setAnnotatedImage(null);
    setDetectionStatus("NORMAL");
    setLatestDetections([]);
  };

  // Start Camera
  const startCamera = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: 640, height: 480, facingMode: "user" }
      });
      streamRef.current = stream;
      setIsStreaming(true);
      
      // Wait for React to render the video element in DOM before attaching stream
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(err => console.error("Error playing video:", err));
        }
      }, 100);
      
      // Setup asynchronous request loop
      lastFrameTimeRef.current = performance.now();
      isProcessingRef.current = false;
      
      const captureLoop = async () => {
        if (!streamRef.current) return; // stopped
        await captureAndDetect();
        // Wait 100ms between requests to avoid overloading but keep it fresh
        detectIntervalRef.current = setTimeout(captureLoop, 100);
      };
      
      detectIntervalRef.current = setTimeout(captureLoop, 500);
    } catch (err) {
      console.error("Error accessing webcam:", err);
      alert("Gagal mengakses webcam. Mohon berikan izin kamera.");
    }
  };

  // Stop Camera
  const stopCamera = () => {
    if (detectIntervalRef.current) {
      clearTimeout(detectIntervalRef.current);
      detectIntervalRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(track => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setIsStreaming(false);
    setAnnotatedImage(null);
    setDetectionStatus("NORMAL");
    setLatestDetections([]);
    isProcessingRef.current = false;
    alarm.stop();
    
    // Clear overlay canvas
    const canvas = overlayCanvasRef.current;
    if (canvas) {
      const ctx = canvas.getContext("2d");
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
  };

  // Draw detections on overlay canvas
  const drawDetections = (detections) => {
    const canvas = overlayCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    if (!detections || detections.length === 0) return;

    const displayWidth = canvas.clientWidth;
    const displayHeight = canvas.clientHeight;
    
    if (canvas.width !== displayWidth || canvas.height !== displayHeight) {
      canvas.width = displayWidth;
      canvas.height = displayHeight;
    }

    const scaleX = displayWidth / 240;
    const scaleY = displayHeight / 180;

    detections.forEach((det) => {
      const [x1, y1, x2, y2] = det.bbox;
      // Mathematically mirror X coordinates to align with mirrored video preview
      const rx1 = displayWidth - (x2 * scaleX);
      const rx2 = displayWidth - (x1 * scaleX);
      const ry1 = y1 * scaleY;
      const ry2 = y2 * scaleY;
      const w = rx2 - rx1;
      const h = ry2 - ry1;

      let color = "#10B981"; // Emerald
      if (det.label === "eyes close" || det.label === "yawn") {
        color = "#EF4444"; // Red
      }

      ctx.strokeStyle = color;
      ctx.lineWidth = 3;
      ctx.strokeRect(rx1, ry1, w, h);

      ctx.fillStyle = color;
      ctx.font = "bold 12px sans-serif";
      const text = `${det.label} (${Math.round(det.confidence * 100)}%)`;
      const textWidth = ctx.measureText(text).width;
      ctx.fillRect(rx1 - 1.5, ry1 - 18, textWidth + 10, 18);

      ctx.fillStyle = "#000000";
      ctx.fillText(text, rx1 + 3, ry1 - 5);
    });
  };

  // Redraw when detections change
  useEffect(() => {
    if (isStreaming) {
      drawDetections(latestDetections);
    }
  }, [latestDetections, isStreaming]);

  // Capture current canvas frame & send to REST API
  const captureAndDetect = async () => {
    if (!videoRef.current || !canvasRef.current || !driverInfo) return;
    if (isProcessingRef.current) return;

    isProcessingRef.current = true;

    const video = videoRef.current;
    const canvas = canvasRef.current;
    const context = canvas.getContext("2d");
    // Draw raw unmirrored video frame
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    
    const base64Image = canvas.toDataURL("image/jpeg", 0.3); // highly optimized compressed JPEG
    
    try {
      const startTime = performance.now();
      const response = await fetch(`${API_URL}/detect`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          image: base64Image,
          driver_id: driverInfo.id,
          latitude: latitude,
          longitude: longitude
        })
      });
      
      if (response.ok) {
        const data = await response.json();
        setDetectionStatus(data.status);
        setElapsedClosed(data.elapsed_closed_time);
        setAnnotatedImage(data.annotated_image);
        setLatestDetections(data.detections);
        
        // Calculate FPS
        const endTime = performance.now();
        const duration = endTime - startTime;
        const currentFps = Math.round(1000 / duration);
        setFps(currentFps > 30 ? 30 : currentFps);
      }
    } catch (err) {
      console.error("Detection API request failed:", err);
    } finally {
      isProcessingRef.current = false;
    }
  };

  // Filtered Logs list for admin search
  const filteredLogs = allLogs.filter(log => {
    return (
      log.driver_name.toLowerCase().includes(searchFilter.toLowerCase()) ||
      log.driver_vehicle.toLowerCase().includes(searchFilter.toLowerCase()) ||
      log.status.toLowerCase().includes(searchFilter.toLowerCase())
    );
  });

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col font-sans transition-all duration-300">
      {/* Top Navbar */}
      <header className="glassmorphism sticky top-0 z-50 px-6 py-4 flex items-center justify-between border-b border-slate-800">
        <div className="flex items-center gap-3">
          <div className="bg-red-500/20 text-red-500 p-2.5 rounded-xl border border-red-500/30 animate-pulse">
            <Shield className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl font-bold tracking-tight bg-gradient-to-r from-white via-slate-200 to-slate-400 bg-clip-text text-transparent m-0 p-0 leading-none">
              AwasKantuk AI
            </h1>
            <p className="text-xs text-slate-400 mt-1">Dashboard Pemantauan Kantuk & Keselamatan</p>
          </div>
        </div>

        {/* Mode Switcher */}
        <div className="flex bg-slate-900 border border-slate-800 rounded-xl p-1">
          <button
            onClick={() => setCurrentMode("driver")}
            className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold transition-all duration-300 ${
              currentMode === "driver"
                ? "bg-slate-800 text-white shadow-md shadow-black/40 border border-slate-700"
                : "text-slate-400 hover:text-white"
            }`}
          >
            <Activity className="w-4 h-4 text-emerald-500" />
            Mode Pengemudi
          </button>
          <button
            onClick={() => setCurrentMode("admin")}
            className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold transition-all duration-300 ${
              currentMode === "admin"
                ? "bg-slate-800 text-white shadow-md shadow-black/40 border border-slate-700"
                : "text-slate-400 hover:text-white"
            }`}
          >
            <LayoutDashboard className="w-4 h-4 text-purple-500" />
            Admin Panel
          </button>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="flex-1 p-6 md:p-8 max-w-7xl w-full mx-auto">
        
        {/* =======================================================
            DRIVER MODE
           ======================================================= */}
        {currentMode === "driver" && (
          <div className="space-y-6 animate-fadeIn">
            {!isLoggedIn ? (
              // Login Screen
              <div className="max-w-md mx-auto my-12 glassmorphism p-8 rounded-3xl border border-slate-800 shadow-2xl relative overflow-hidden">
                <div className="absolute top-0 right-0 w-32 h-32 bg-purple-500/10 rounded-full blur-3xl"></div>
                <div className="absolute bottom-0 left-0 w-32 h-32 bg-emerald-500/10 rounded-full blur-3xl"></div>
                
                <div className="flex flex-col items-center text-center mb-8">
                  <div className="bg-emerald-500/10 text-emerald-400 p-4 rounded-full border border-emerald-500/20 mb-4">
                    <Activity className="w-10 h-10" />
                  </div>
                  <h2 className="text-2xl font-bold text-white mb-2">Login Pengemudi</h2>
                  <p className="text-sm text-slate-400 max-w-xs">
                    Masukan detail kendaraan dan nama Anda untuk mengaktifkan AI Monitoring System.
                  </p>
                </div>

                <form onSubmit={handleLogin} className="space-y-5">
                  <div>
                    <label className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-2">Nama Lengkap</label>
                    <div className="relative">
                      <User className="absolute left-3.5 top-3.5 w-5 h-5 text-slate-500" />
                      <input
                        type="text"
                        required
                        placeholder="Contoh: Budi Santoso"
                        value={driverName}
                        onChange={(e) => setDriverName(e.target.value)}
                        className="w-full bg-slate-900 border border-slate-800 rounded-xl py-3 pl-11 pr-4 text-white focus:outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 transition-all placeholder:text-slate-600"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-2">Nomor Polisi / Identitas Kendaraan</label>
                    <div className="relative">
                      <Truck className="absolute left-3.5 top-3.5 w-5 h-5 text-slate-500" />
                      <input
                        type="text"
                        required
                        placeholder="Contoh: B 1234 CD (Truk Logistik)"
                        value={vehiclePlate}
                        onChange={(e) => setVehiclePlate(e.target.value)}
                        className="w-full bg-slate-900 border border-slate-800 rounded-xl py-3 pl-11 pr-4 text-white focus:outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 transition-all placeholder:text-slate-600"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    className="w-full bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-slate-950 font-bold py-3.5 px-4 rounded-xl transition-all shadow-lg shadow-emerald-500/20 hover:shadow-emerald-500/30 flex items-center justify-center gap-2 mt-2"
                  >
                    Mulai Monitoring
                  </button>
                </form>
              </div>
            ) : (
              // Active Driver Streaming & Detection Panel
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
                
                {/* Left Panel: Profile and Controls */}
                <div className="lg:col-span-1 space-y-6">
                  {/* Driver Profile */}
                  <div className="glassmorphism p-6 rounded-2xl border border-slate-800">
                    <div className="flex items-center gap-4 mb-5">
                      <div className="bg-emerald-500/10 text-emerald-400 p-3 rounded-full border border-emerald-500/20">
                        <User className="w-6 h-6" />
                      </div>
                      <div>
                        <h3 className="font-bold text-white leading-none mb-1">{driverInfo.name}</h3>
                        <p className="text-xs text-slate-400 flex items-center gap-1 mt-1">
                          <Truck className="w-3.5 h-3.5 text-slate-500" /> {driverInfo.vehicle}
                        </p>
                      </div>
                    </div>

                    <div className="space-y-3 pt-3 border-t border-slate-900 text-sm">
                      <div className="flex justify-between">
                        <span className="text-slate-400">ID Pengemudi</span>
                        <span className="font-mono text-emerald-400">{driverInfo.id}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-400">Status Sistem</span>
                        <span className={`font-semibold ${isStreaming ? "text-emerald-400 flex items-center gap-1.5" : "text-amber-500"}`}>
                          {isStreaming ? (
                            <>
                              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-ping"></span>
                              Aktif (AI Monitoring)
                            </>
                          ) : "Menunggu Aktivasi"}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-400">Kecepatan Inferensi</span>
                        <span className="font-mono text-slate-300">{isStreaming ? `${fps} FPS` : "-"}</span>
                      </div>
                    </div>

                    {/* Camera Control Buttons */}
                    <div className="mt-6 space-y-3">
                      {!isStreaming ? (
                        <button
                          onClick={startCamera}
                          className="w-full bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold py-3 px-4 rounded-xl transition-all flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/20"
                        >
                          <Play className="w-4 h-4" /> Buka Kamera
                        </button>
                      ) : (
                        <button
                          onClick={stopCamera}
                          className="w-full bg-red-500 hover:bg-red-400 text-white font-bold py-3 px-4 rounded-xl transition-all flex items-center justify-center gap-2 shadow-lg shadow-red-500/20"
                        >
                          <Square className="w-4 h-4" /> Stop Kamera
                        </button>
                      )}
                      
                      <button
                        onClick={handleLogout}
                        className="w-full bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-300 font-semibold py-2.5 px-4 rounded-xl transition-all text-xs"
                      >
                        Keluar Akun
                      </button>
                    </div>
                  </div>

                  {/* Geolocation Card */}
                  <div className="glassmorphism p-6 rounded-2xl border border-slate-800">
                    <h4 className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-4 flex items-center gap-2">
                      <MapPin className="w-4 h-4 text-emerald-500" /> Peta Lokasi Driver (Real-Time)
                    </h4>

                    {/* Interactive Google Map Embed */}
                    <div className="w-full h-44 rounded-xl overflow-hidden border border-slate-200 mb-4 shadow-sm bg-slate-100">
                      <iframe
                        title="Driver Live Map"
                        width="100%"
                        height="100%"
                        frameBorder="0"
                        style={{ border: 0 }}
                        src={`https://maps.google.com/maps?q=${latitude},${longitude}&z=14&output=embed`}
                        allowFullScreen
                      ></iframe>
                    </div>

                    <div className="grid grid-cols-2 gap-4">
                      <div className="bg-slate-950 border border-slate-900 p-3.5 rounded-xl text-center">
                        <p className="text-xs text-slate-400 mb-1">Latitude</p>
                        <p className="font-mono font-bold text-slate-200">{latitude.toFixed(6)}</p>
                      </div>
                      <div className="bg-slate-950 border border-slate-900 p-3.5 rounded-xl text-center">
                        <p className="text-xs text-slate-400 mb-1">Longitude</p>
                        <p className="font-mono font-bold text-slate-200">{longitude.toFixed(6)}</p>
                      </div>
                    </div>
                    <a 
                      href={`https://www.google.com/maps?q=${latitude},${longitude}`}
                      target="_blank" 
                      rel="noopener noreferrer"
                      className="mt-4 block text-center text-xs font-semibold text-emerald-400 hover:text-emerald-300 transition-colors py-2 bg-emerald-500/5 hover:bg-emerald-500/10 rounded-lg border border-emerald-500/15"
                    >
                      Buka di Google Maps Utama
                    </a>
                  </div>
                </div>

                {/* Right Panel: Live Feed Webcam View */}
                <div className="lg:col-span-2 space-y-6">
                  
                  {/* Drowsiness Banner Alert */}
                  {isStreaming && (
                    <div className={`p-5 rounded-2xl border transition-all duration-500 flex items-center gap-4 ${
                      detectionStatus === "DROWSY"
                        ? "bg-red-500/10 border-red-500/40 text-red-300 animate-pulse-fast drowsy-glow"
                        : "bg-emerald-500/5 border-emerald-500/10 text-emerald-300"
                    }`}>
                      <div className={`p-3 rounded-full border ${
                        detectionStatus === "DROWSY" 
                          ? "bg-red-500/20 border-red-500/30 text-red-500 animate-bounce" 
                          : "bg-emerald-500/10 border-emerald-500/20 text-emerald-500"
                      }`}>
                        <AlertTriangle className="w-7 h-7" />
                      </div>
                      <div>
                        <h4 className="font-extrabold text-lg uppercase tracking-wide">
                          Status: {detectionStatus}
                        </h4>
                        <p className="text-xs text-slate-400 mt-1">
                          {detectionStatus === "DROWSY" 
                            ? `PERINGATAN! Anda mengantuk selama ${elapsedClosed} detik! Kurangi kecepatan dan segera istirahat.`
                            : "Sistem mendeteksi fokus berkendara Anda berada dalam batas normal."
                          }
                        </p>
                      </div>
                    </div>
                  )}

                  {/* Video Viewport Container */}
                  <div className="w-full glassmorphism p-5 rounded-3xl border border-slate-800 shadow-2xl relative overflow-hidden aspect-video flex items-center justify-center bg-slate-950">
                    
                    {/* Hidden Capture Canvas */}
                    <canvas 
                      ref={canvasRef} 
                      className="hidden" 
                      width="240" 
                      height="180" 
                    />

                    {/* Stream View */}
                    {isStreaming ? (
                      <div className="relative w-full h-full flex items-center justify-center">
                        <video 
                          ref={videoRef} 
                          className="w-full h-full object-fill rounded-2xl border border-slate-900"
                          style={{ transform: "scaleX(-1)" }}
                          playsInline 
                          muted 
                          autoPlay
                        />
                        <canvas
                          ref={overlayCanvasRef}
                          className="absolute top-0 left-0 w-full h-full pointer-events-none rounded-2xl"
                        />
                      </div>
                    ) : (
                      <div className="text-center p-8 max-w-sm">
                        <div className="bg-slate-900 text-slate-600 p-6 rounded-full inline-block border border-slate-800 mb-4">
                          <Shield className="w-12 h-12" />
                        </div>
                        <h4 className="text-lg font-bold text-white mb-2">Live AI Monitor Kamera</h4>
                        <p className="text-xs text-slate-500 leading-relaxed">
                          Tekan tombol <strong>Buka Kamera</strong> untuk mengaktifkan video feed, pemantauan status kantuk, deteksi mata tertutup, dan notifikasi alarm.
                        </p>
                      </div>
                    )}
                  </div>
                </div>

              </div>
            )}
          </div>
        )}

        {/* =======================================================
            ADMIN DASHBOARD PANEL
           ======================================================= */}
        {currentMode === "admin" && (
          <div className="space-y-6 animate-fadeIn">
            {!isAdminLoggedIn ? (
              // Admin Login Screen
              <div className="max-w-md mx-auto my-12 glassmorphism p-8 rounded-3xl border border-slate-800 shadow-2xl relative overflow-hidden">
                <div className="absolute top-0 right-0 w-32 h-32 bg-purple-500/10 rounded-full blur-3xl"></div>
                <div className="absolute bottom-0 left-0 w-32 h-32 bg-emerald-500/10 rounded-full blur-3xl"></div>
                
                <div className="flex flex-col items-center text-center mb-8">
                  <div className="bg-purple-500/10 text-purple-400 p-4 rounded-full border border-purple-500/20 mb-4">
                    <Shield className="w-10 h-10 animate-pulse" />
                  </div>
                  <h2 className="text-2xl font-bold text-white mb-2">Admin Portal</h2>
                  <p className="text-sm text-slate-400 max-w-xs">
                    Masukan detail login Administrator untuk memantau aktivitas pengemudi dan analitik YOLO.
                  </p>
                </div>

                <form 
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (adminUsername === "admin" && adminPassword === "admin") {
                      setIsAdminLoggedIn(true);
                      setAdminLoginError("");
                    } else {
                      setAdminLoginError("Username atau password salah!");
                    }
                  }} 
                  className="space-y-5"
                >
                  {adminLoginError && (
                    <div className="bg-red-500/10 border border-red-500/20 text-red-400 text-xs py-2.5 px-3.5 rounded-lg text-center font-semibold animate-shake">
                      {adminLoginError}
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-2">Username</label>
                    <div className="relative">
                      <User className="absolute left-3.5 top-3.5 w-5 h-5 text-slate-500" />
                      <input
                        type="text"
                        required
                        placeholder="Masukkan username"
                        value={adminUsername}
                        onChange={(e) => setAdminUsername(e.target.value)}
                        className="w-full bg-slate-900 border border-slate-800 rounded-xl py-3 pl-11 pr-4 text-white focus:outline-none focus:border-purple-500 focus:ring-1 focus:ring-purple-500 transition-all placeholder:text-slate-650"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-2">Password</label>
                    <div className="relative">
                      <Shield className="absolute left-3.5 top-3.5 w-5 h-5 text-slate-500" />
                      <input
                        type="password"
                        required
                        placeholder="••••••••"
                        value={adminPassword}
                        onChange={(e) => setAdminPassword(e.target.value)}
                        className="w-full bg-slate-900 border border-slate-800 rounded-xl py-3 pl-11 pr-4 text-white focus:outline-none focus:border-purple-500 focus:ring-1 focus:ring-purple-500 transition-all placeholder:text-slate-650"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    className="w-full bg-gradient-to-r from-purple-500 to-indigo-500 hover:from-purple-400 hover:to-indigo-400 text-white font-bold py-3.5 px-4 rounded-xl transition-all shadow-lg shadow-purple-500/20 hover:shadow-purple-500/30 flex items-center justify-center gap-2 mt-2"
                  >
                    Masuk Admin
                  </button>

                  <div className="text-center mt-4">
                    <p className="text-3xs text-slate-500 italic">Kredensial default: admin / admin</p>
                  </div>
                </form>
              </div>
            ) : (
              <>
            
            {/* Dashboard Stats Cards Grid */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              
              <div className="glassmorphism p-6 rounded-2xl border border-slate-800 relative overflow-hidden flex items-center justify-between">
                <div className="absolute -right-6 -bottom-6 w-24 h-24 bg-purple-500/10 rounded-full blur-xl"></div>
                <div>
                  <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-2 flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5 text-purple-500" /> Total Drivers Terdaftar
                  </p>
                  <h3 className="text-3xl font-extrabold text-white">{globalStats.total_drivers}</h3>
                  <p className="text-2xs text-slate-500 mt-1">Terdaftar dalam database lokal</p>
                </div>
                <div className="bg-purple-500/10 text-purple-400 p-4 rounded-xl border border-purple-500/20">
                  <Users className="w-6 h-6" />
                </div>
              </div>

              <div className="glassmorphism p-6 rounded-2xl border border-slate-800 relative overflow-hidden flex items-center justify-between">
                <div className="absolute -right-6 -bottom-6 w-24 h-24 bg-red-500/10 rounded-full blur-xl"></div>
                <div>
                  <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-2 flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 text-red-500" /> Total Deteksi Kantuk
                  </p>
                  <h3 className="text-3xl font-extrabold text-red-500">{globalStats.total_drowsy_events}</h3>
                  <p className="text-2xs text-slate-500 mt-1">Akumulasi seluruh insiden terdeteksi</p>
                </div>
                <div className="bg-red-500/10 text-red-400 p-4 rounded-xl border border-red-500/20">
                  <AlertTriangle className="w-6 h-6" />
                </div>
              </div>

              <div className="glassmorphism p-6 rounded-2xl border border-slate-800 relative overflow-hidden flex items-center justify-between">
                <div className="absolute -right-6 -bottom-6 w-24 h-24 bg-amber-500/10 rounded-full blur-xl"></div>
                <div>
                  <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-2 flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-amber-500" /> Kejadian Kantuk Hari Ini
                  </p>
                  <h3 className="text-3xl font-extrabold text-amber-400">{globalStats.drowsy_today}</h3>
                  <p className="text-2xs text-slate-500 mt-1">Waktu lokal server 24 jam</p>
                </div>
                <div className="bg-amber-500/10 text-amber-400 p-4 rounded-xl border border-amber-500/20">
                  <TrendingUp className="w-6 h-6" />
                </div>
              </div>

            </div>

            {/* Content Tabs (Overview, Logs, Driver Profiles) */}
            <div className="glassmorphism rounded-3xl border border-slate-800 overflow-hidden shadow-2xl">
              
              <div className="flex border-b border-slate-800 bg-slate-900/50 px-6 py-2">
                <button
                  onClick={() => setAdminTab("overview")}
                  className={`px-4 py-3 text-sm font-semibold border-b-2 transition-all flex items-center gap-2 ${
                    adminTab === "overview" 
                      ? "border-emerald-500 text-white" 
                      : "border-transparent text-slate-400 hover:text-white"
                  }`}
                >
                  <Compass className="w-4 h-4" /> Live Tracking & Alerts
                </button>
                <button
                  onClick={() => setAdminTab("logs")}
                  className={`px-4 py-3 text-sm font-semibold border-b-2 transition-all flex items-center gap-2 ${
                    adminTab === "logs" 
                      ? "border-emerald-500 text-white" 
                      : "border-transparent text-slate-400 hover:text-white"
                  }`}
                >
                  <History className="w-4 h-4" /> Riwayat Log Deteksi
                </button>
                <button
                  onClick={() => setAdminTab("drivers")}
                  className={`px-4 py-3 text-sm font-semibold border-b-2 transition-all flex items-center gap-2 ${
                    adminTab === "drivers" 
                      ? "border-emerald-500 text-white" 
                      : "border-transparent text-slate-400 hover:text-white"
                  }`}
                >
                  <Users className="w-4 h-4" /> Performa Pengemudi
                </button>
              </div>

              <div className="p-6">
                
                {/* TAB 1: Live Overview and GPS Map logs */}
                {adminTab === "overview" && (
                  <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                    
                    {/* Live Stream alerts queue & Driver Camera Grid */}
                    <div className="lg:col-span-2 space-y-6">
                      
                      {/* Active Drivers Live Streams */}
                      <div className="space-y-4">
                        <h3 className="text-base font-bold text-white flex items-center gap-2">
                          <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-ping"></span>
                          Monitoring Kamera Driver Aktif (Real-Time)
                        </h3>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          {activeStreams.length === 0 ? (
                            <div className="col-span-full text-center py-8 text-slate-550 bg-slate-900/30 border border-slate-900 rounded-2xl text-xs italic">
                              Tidak ada pengemudi yang sedang aktif streaming saat ini.
                            </div>
                          ) : (
                            activeStreams.map((stream) => (
                              <div 
                                key={stream.driver_id} 
                                className={`p-4 rounded-2xl bg-slate-950 border transition-all duration-300 ${
                                  stream.status === "DROWSY" 
                                    ? "border-red-500/50 shadow-lg shadow-red-500/10" 
                                    : "border-slate-800"
                                }`}
                              >
                                <div className="flex justify-between items-center mb-2.5">
                                  <div className="min-w-0 pr-2">
                                    <h4 className="font-bold text-white text-xs truncate">{stream.driver_name}</h4>
                                    <p className="text-3xs text-slate-500 truncate">{stream.driver_vehicle}</p>
                                  </div>
                                  <span className={`px-2 py-0.5 rounded text-3xs font-extrabold uppercase shrink-0 ${
                                    stream.status === "DROWSY" 
                                      ? "bg-red-500/20 text-red-400 border border-red-500/20 animate-pulse" 
                                      : "bg-emerald-500/20 text-emerald-400 border border-emerald-500/20"
                                  }`}>
                                    {stream.status}
                                  </span>
                                </div>
                                <div className="aspect-video relative overflow-hidden rounded-xl border border-slate-900 bg-slate-900 flex items-center justify-center">
                                  <img 
                                    src={stream.image} 
                                    alt={`${stream.driver_name} Live Feed`}
                                    className="w-full h-full object-cover"
                                  />
                                </div>

                                {/* Live Trip Map of Active Driver */}
                                <div className="mt-3 w-full h-28 rounded-lg overflow-hidden border border-slate-250 shadow-2xs">
                                  <iframe
                                    title={`Live Trip Map - ${stream.driver_name}`}
                                    width="100%"
                                    height="100%"
                                    frameBorder="0"
                                    style={{ border: 0 }}
                                    src={`https://maps.google.com/maps?q=${stream.latitude},${stream.longitude}&z=14&output=embed`}
                                  ></iframe>
                                </div>
                                <div className="mt-2 flex justify-between items-center text-3xs text-slate-500 font-mono">
                                  <span>Posisi: {stream.latitude?.toFixed(5)}, {stream.longitude?.toFixed(5)}</span>
                                  <a 
                                    href={`https://www.google.com/maps?q=${stream.latitude},${stream.longitude}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-emerald-400 hover:text-emerald-300 font-bold"
                                  >
                                    Buka Maps &rarr;
                                  </a>
                                </div>
                              </div>
                            ))
                          )}
                        </div>
                      </div>

                      {/* Live Stream alerts queue */}
                      <div className="flex justify-between items-center">
                        <h3 className="text-base font-bold text-white flex items-center gap-2">
                          <span className="w-2.5 h-2.5 rounded-full bg-red-500 animate-ping"></span>
                          Aliran Peringatan Real-Time
                        </h3>
                        <span className="text-3xs text-slate-500 italic">Auto-refresh setiap 3 detik</span>
                      </div>
                      
                      <div className="space-y-3 max-h-[420px] overflow-y-auto pr-2">
                        {globalStats.recent_alerts.length === 0 ? (
                          <div className="text-center py-12 text-slate-500 bg-slate-900/30 border border-slate-900 rounded-2xl">
                            Belum ada laporan kantuk terdeteksi.
                          </div>
                        ) : (
                          globalStats.recent_alerts.map((alert) => (
                            <div 
                              key={alert.id} 
                              className="p-4 rounded-xl bg-red-500/5 border border-red-500/20 flex flex-col md:flex-row md:items-center justify-between gap-3 hover:bg-red-500/10 transition-colors"
                            >
                              <div className="flex items-start gap-3">
                                <div className="bg-red-500/10 text-red-500 p-2 rounded-lg mt-0.5">
                                  <AlertTriangle className="w-5 h-5" />
                                </div>
                                <div>
                                  <h4 className="font-bold text-white text-sm">{alert.driver_name}</h4>
                                  <p className="text-2xs text-slate-400 flex items-center gap-1.5 mt-0.5">
                                    <Truck className="w-3 h-3 text-slate-500" /> {alert.driver_vehicle}
                                    <span className="text-slate-600">|</span>
                                    <Clock className="w-3 h-3 text-slate-500" /> {alert.timestamp}
                                  </p>
                                </div>
                              </div>

                              <div className="flex items-center justify-between md:justify-end gap-4 border-t md:border-t-0 border-slate-900/50 pt-2.5 md:pt-0">
                                <div className="text-left md:text-right">
                                  <span className="px-2 py-0.5 rounded text-3xs font-extrabold uppercase bg-red-500/20 text-red-400 border border-red-500/20">
                                    Conf: {Math.round(alert.confidence * 100)}%
                                  </span>
                                </div>
                                <a 
                                  href={`https://www.google.com/maps?q=${alert.latitude},${alert.longitude}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="flex items-center gap-1 text-2xs text-emerald-400 hover:underline"
                                >
                                  <MapPin className="w-3.5 h-3.5" /> Lacak Lokasi GPS
                                </a>
                              </div>
                            </div>
                          ))
                        )}
                      </div>
                    </div>

                    {/* Geolocation visual Map Card info */}
                    <div className="lg:col-span-1 glassmorphism p-5 rounded-2xl border border-slate-800 space-y-4">
                      <h4 className="text-sm font-bold text-white flex items-center gap-2">
                        <MapPin className="w-4 h-4 text-emerald-500" /> Peta Insiden Terakhir (Live)
                      </h4>
                      
                      {/* Dynamic Admin Interactive Incident Map */}
                      {globalStats.recent_alerts && globalStats.recent_alerts.length > 0 ? (
                        <div className="w-full h-44 rounded-xl overflow-hidden border border-slate-200 shadow-sm bg-slate-100">
                          <iframe
                            title="Admin Incident Map"
                            width="100%"
                            height="100%"
                            frameBorder="0"
                            style={{ border: 0 }}
                            src={`https://maps.google.com/maps?q=${globalStats.recent_alerts[0].latitude},${globalStats.recent_alerts[0].longitude}&z=13&output=embed`}
                            allowFullScreen
                          ></iframe>
                        </div>
                      ) : (
                        <div className="w-full h-44 rounded-xl border border-dashed border-slate-300 flex items-center justify-center text-3xs text-slate-500 bg-slate-50 italic">
                          Belum ada insiden terdeteksi
                        </div>
                      )}

                      <p className="text-xs text-slate-400 leading-relaxed mt-2">
                        Di bawah ini adalah ringkasan koordinat GPS lokasi pengemudi saat terdeteksi mengantuk. Klik link untuk mengarahkannya langsung ke peta navigasi.
                      </p>

                      <div className="bg-slate-950 border border-slate-900 rounded-xl p-4 space-y-3.5 max-h-[300px] overflow-y-auto">
                        {globalStats.recent_alerts.slice(0, 3).map((item, idx) => (
                          <div key={item.id} className="text-xs border-b border-slate-900 pb-3 last:border-b-0 last:pb-0">
                            <p className="font-bold text-slate-200">{item.driver_name} ({item.driver_vehicle})</p>
                            <p className="text-2xs text-slate-500 mt-0.5">{item.timestamp}</p>
                            <div className="mt-2 flex items-center justify-between text-2xs text-slate-400">
                              <span className="font-mono">Lat: {item.latitude.toFixed(4)}, Lon: {item.longitude.toFixed(4)}</span>
                              <a 
                                href={`https://www.google.com/maps?q=${item.latitude},${item.longitude}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-emerald-400 hover:text-emerald-300 font-semibold"
                              >
                                Buka Peta &rarr;
                              </a>
                            </div>
                          </div>
                        ))}
                        {globalStats.recent_alerts.length === 0 && (
                          <p className="text-2xs text-slate-600 text-center py-6">Peta koordinat tidak tersedia.</p>
                        )}
                      </div>
                    </div>

                  </div>
                )}

                {/* TAB 2: Table showing historical logs with Search */}
                {adminTab === "logs" && (
                  <div className="space-y-4">
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                      <h3 className="text-base font-bold text-white flex items-center gap-2">
                        <FileText className="w-4 h-4 text-emerald-500" /> Riwayat Log Peringatan Kantuk
                      </h3>
                      
                      {/* Search input */}
                      <div className="relative max-w-xs w-full">
                        <input
                          type="text"
                          placeholder="Cari driver, nopol, status..."
                          value={searchFilter}
                          onChange={(e) => setSearchFilter(e.target.value)}
                          className="w-full bg-slate-950 border border-slate-800 rounded-lg py-2 px-3 pl-9 text-xs text-white placeholder:text-slate-600 focus:outline-none focus:border-emerald-500"
                        />
                        <Compass className="absolute left-3 top-2.5 w-4 h-4 text-slate-600" />
                      </div>
                    </div>

                    <div className="overflow-x-auto rounded-xl border border-slate-900 bg-slate-950">
                      <table className="w-full border-collapse text-xs text-left">
                        <thead>
                          <tr className="bg-slate-900 border-b border-slate-850 text-slate-400 font-semibold uppercase tracking-wider">
                            <th className="p-3.5">Log ID</th>
                            <th className="p-3.5">Pengemudi</th>
                            <th className="p-3.5">Kendaraan</th>
                            <th className="p-3.5">Status</th>
                            <th className="p-3.5 text-center">Confidence</th>
                            <th className="p-3.5">Waktu Kejadian</th>
                            <th className="p-3.5">Aksi GPS</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-900 text-slate-300">
                          {filteredLogs.length === 0 ? (
                            <tr>
                              <td colSpan="7" className="text-center py-12 text-slate-500">
                                Tidak ada log deteksi yang cocok dengan pencarian Anda.
                              </td>
                            </tr>
                          ) : (
                            filteredLogs.map((log) => (
                              <tr key={log.id} className="hover:bg-slate-900/50 transition-colors">
                                <td className="p-3.5 font-mono text-slate-500">#{log.id}</td>
                                <td className="p-3.5 font-bold text-white">{log.driver_name}</td>
                                <td className="p-3.5">{log.driver_vehicle}</td>
                                <td className="p-3.5">
                                  <span className="px-2 py-0.5 rounded text-3xs font-extrabold uppercase bg-red-500/20 text-red-400 border border-red-500/20">
                                    {log.status}
                                  </span>
                                </td>
                                <td className="p-3.5 text-center font-mono text-slate-400">
                                  {Math.round(log.confidence * 100)}%
                                </td>
                                <td className="p-3.5 text-slate-400">{log.timestamp}</td>
                                <td className="p-3.5">
                                  <a 
                                    href={`https://www.google.com/maps?q=${log.latitude},${log.longitude}`}
                                    target="_blank" 
                                    rel="noopener noreferrer"
                                    className="text-emerald-400 hover:text-emerald-300 hover:underline flex items-center gap-1"
                                  >
                                    <MapPin className="w-3.5 h-3.5" /> Google Maps
                                  </a>
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {/* TAB 3: List of all registered drivers with sleep counters */}
                {adminTab === "drivers" && (
                  <div className="space-y-6">
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                      <h3 className="text-base font-bold text-white flex items-center gap-2">
                        <Users className="w-4 h-4 text-emerald-500" /> Analitik Performa Pengemudi
                      </h3>
                    </div>

                    {/* New Driver Registration Card */}
                    <div className="glassmorphism p-6 rounded-2xl border border-slate-800 relative overflow-hidden">
                      <div className="absolute top-0 right-0 w-32 h-32 bg-emerald-500/5 rounded-full blur-3xl"></div>
                      <h4 className="text-sm font-bold text-white mb-4 flex items-center gap-2">
                        <User className="w-4 h-4 text-emerald-500" /> Daftarkan Pengemudi / Kendaraan Baru
                      </h4>
                      <form onSubmit={handleRegisterDriver} className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
                        <div>
                          <label className="block text-3xs font-semibold text-slate-400 uppercase tracking-wider mb-2">Nama Lengkap Driver</label>
                          <input
                            type="text"
                            required
                            placeholder="Contoh: Ahmad Wijaya"
                            value={newDriverName}
                            onChange={(e) => setNewDriverName(e.target.value)}
                            className="w-full bg-slate-900 border border-slate-800 rounded-xl py-2.5 px-3 text-xs text-white placeholder:text-slate-600 focus:outline-none focus:border-emerald-500"
                          />
                        </div>
                        <div>
                          <label className="block text-3xs font-semibold text-slate-400 uppercase tracking-wider mb-2">Identitas Kendaraan / Nopol</label>
                          <input
                            type="text"
                            required
                            placeholder="Contoh: B 9081 TGA (Truk Logistik)"
                            value={newDriverVehicle}
                            onChange={(e) => setNewDriverVehicle(e.target.value)}
                            className="w-full bg-slate-900 border border-slate-800 rounded-xl py-2.5 px-3 text-xs text-white placeholder:text-slate-600 focus:outline-none focus:border-emerald-500"
                          />
                        </div>
                        <button
                          type="submit"
                          disabled={isRegisteringDriver}
                          className="bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-bold py-2.5 px-4 rounded-xl text-xs transition-all shadow-md shadow-emerald-500/10 flex items-center justify-center gap-2"
                        >
                          {isRegisteringDriver ? "Mendaftarkan..." : "Tambah Akun Driver"}
                        </button>
                      </form>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                      {allDrivers.length === 0 ? (
                        <div className="col-span-full text-center py-12 text-slate-500">
                          Belum ada data pengemudi terdaftar.
                        </div>
                      ) : (
                        allDrivers.map((driver) => (
                          <div 
                            key={driver.id} 
                            className="p-5 rounded-2xl bg-slate-950 border border-slate-900 flex flex-col justify-between gap-4"
                          >
                            <div className="flex items-start justify-between">
                              <div className="flex items-center gap-3">
                                <div className="bg-slate-900 border border-slate-800 p-2.5 rounded-xl text-slate-400">
                                  <User className="w-5 h-5" />
                                </div>
                                <div>
                                  <h4 className="font-bold text-white text-sm">{driver.name}</h4>
                                  <p className="text-2xs text-slate-500 mt-0.5">{driver.vehicle}</p>
                                </div>
                              </div>
                              <span className="text-3xs font-mono text-slate-600">ID #{driver.id}</span>
                            </div>

                            <div className="bg-slate-900/50 p-4 rounded-xl border border-slate-900 grid grid-cols-2 gap-2 text-center">
                              <div>
                                <p className="text-3xs text-slate-500 uppercase font-semibold">Kejadian Kantuk</p>
                                <p className={`text-xl font-extrabold mt-1 ${driver.drowsiness_count > 5 ? "text-red-500 animate-pulse" : "text-amber-400"}`}>
                                  {driver.drowsiness_count}
                                </p>
                              </div>
                              <div>
                                <p className="text-3xs text-slate-500 uppercase font-semibold">Tingkat Risiko</p>
                                <p className={`text-xs font-bold px-2 py-0.5 rounded-full inline-block mt-1.5 ${
                                  driver.drowsiness_count === 0 
                                    ? "bg-emerald-500/10 text-emerald-400 border border-emerald-500/20" 
                                    : driver.drowsiness_count <= 3
                                    ? "bg-amber-500/10 text-amber-400 border border-amber-500/20"
                                    : "bg-red-500/10 text-red-400 border border-red-500/20 animate-pulse"
                                }`}>
                                  {driver.drowsiness_count === 0 ? "Aman" : driver.drowsiness_count <= 3 ? "Sedang" : "Tinggi"}
                                </p>
                              </div>
                            </div>

                            <p className="text-3xs text-slate-600 italic">Mulai dipantau sejak: {driver.created_at}</p>

                             {driver.latitude && driver.longitude && driver.latitude !== 0 ? (
                               <div className="pt-3 border-t border-slate-900 flex justify-between items-center text-2xs text-slate-400">
                                 <span className="flex items-center gap-1">
                                   <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
                                   Posisi: {driver.latitude.toFixed(5)}, {driver.longitude.toFixed(5)}
                                 </span>
                                 <a 
                                   href={`https://www.google.com/maps?q=${driver.latitude},${driver.longitude}`}
                                   target="_blank"
                                   rel="noopener noreferrer"
                                   className="text-emerald-400 hover:text-emerald-300 font-bold flex items-center gap-0.5"
                                 >
                                   <MapPin className="w-3 h-3" /> Live
                                 </a>
                                </div>
                             ) : (
                               <div className="pt-3 border-t border-slate-900 text-3xs text-slate-600 flex justify-between items-center">
                                 <span>Driver belum aktif mengirim sinyal</span>
                                 <span className="text-slate-700 italic">Offline</span>
                               </div>
                             )}
                           </div>
                        ))
                      )}
                    </div>
                  </div>
                )}

              </div>
            </div>
          </>
        )}
      </div>
    )}

      </main>

      {/* Footer */}
      <footer className="mt-auto px-6 py-5 border-t border-slate-900 bg-slate-950 flex flex-col md:flex-row items-center justify-between text-2xs text-slate-500 gap-3">
        <p>&copy; {new Date().getFullYear()} AwasKantuk AI - Sistem Pemantauan Keselamatan &amp; Kantuk Pengemudi.</p>
        <p className="flex items-center gap-1.5 text-slate-600">
          Powered by <span className="text-emerald-500/80 font-bold">YOLO11s</span> &amp; <span className="text-emerald-500/80 font-bold">React</span>
        </p>
      </footer>
    </div>
  );
}

export default App;
