package server

import "net"

// IsPrivateLANIPv4 reports whether ip is a private RFC1918 IPv4 address.
func IsPrivateLANIPv4(ip net.IP) bool {
	if ip == nil {
		return false
	}
	return ip[0] == 192 && ip[1] == 168 ||
		ip[0] == 10 ||
		(ip[0] == 172 && ip[1] >= 16 && ip[1] <= 31)
}

// GetLocalIP discovers the preferred LAN IPv4 address of the host.
func GetLocalIP() string {
	if conn, err := net.Dial("udp4", "8.8.8.8:80"); err == nil {
		defer conn.Close()
		if addr, ok := conn.LocalAddr().(*net.UDPAddr); ok {
			if ip4 := addr.IP.To4(); ip4 != nil && !ip4.IsLoopback() && !ip4.IsLinkLocalUnicast() {
				return ip4.String()
			}
		}
	}
	addrs, err := net.InterfaceAddrs()
	if err != nil {
		return "127.0.0.1"
	}
	var fallback string
	for _, a := range addrs {
		ipnet, ok := a.(*net.IPNet)
		if !ok || ipnet.IP.IsLoopback() {
			continue
		}
		if ip4 := ipnet.IP.To4(); ip4 != nil {
			if IsPrivateLANIPv4(ip4) {
				return ip4.String()
			}
			if fallback == "" && !ip4.IsLinkLocalUnicast() {
				fallback = ip4.String()
			}
		}
	}
	if fallback != "" {
		return fallback
	}
	return "127.0.0.1"
}
